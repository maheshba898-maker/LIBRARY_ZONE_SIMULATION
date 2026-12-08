/**
 * Main Application Controller
 * Connects the 60fps LibrarySimulation Canvas with:
 *  - Live KNN vs Plain max() vs Naive (>65 dB) Comparator UI
 *  - Administrator / Librarian Alert Console & KPI Counters
 *  - 5 One-Click Evaluator Viva Scenarios + Guided Auto-Demo Tour
 *  - Voice Volume Slider, Speed Toggle, Sound FX Toggle & Python Code Modal
 */

(function () {
  const canvas = document.getElementById('libraryCanvas');
  const globalAlertBanner = document.getElementById('globalAlertBanner');
  const globalAlertText = document.getElementById('globalAlertText');
  const narratorTag = document.getElementById('narratorTag');
  const narratorText = document.getElementById('narratorText');

  const liveVectorCode = document.getElementById('liveVectorCode');
  const adaptiveStrip = document.getElementById('adaptiveStrip');
  const floorVal = document.getElementById('floorVal');
  const dynThrVal = document.getElementById('dynThrVal');
  const sensorBarsEl = document.getElementById('sensorBars');
  const cmpNaiveVal = document.getElementById('cmpNaiveVal');
  const cmpMaxVal = document.getElementById('cmpMaxVal');
  const cmpKnnVal = document.getElementById('cmpKnnVal');
  const cmpKnnSub = document.getElementById('cmpKnnSub');
  const nnDist = document.getElementById('nnDist');
  const nnConf = document.getElementById('nnConf');

  const kpiAlerts = document.getElementById('kpiAlerts');
  const kpiIgnored = document.getElementById('kpiIgnored');
  const kpiActive = document.getElementById('kpiActive');
  const alertFeed = document.getElementById('alertFeed');

  const btnAcUnit = document.getElementById('btnAcUnit');
  const btnSpeed = document.getElementById('btnSpeed');
  const btnSound = document.getElementById('btnSound');
  const btnCodeModal = document.getElementById('btnCodeModal');
  const btnReset = document.getElementById('btnReset');
  const btnClearLog = document.getElementById('btnClearLog');
  const codeModal = document.getElementById('codeModal');
  const btnCloseModal = document.getElementById('btnCloseModal');
  const talkVolSlider = document.getElementById('talkVolSlider');
  const talkVolVal = document.getElementById('talkVolVal');

  let totalAlertsCount = 0;
  let totalBlockedCount = 0;
  let activeScenarioId = null;
  let tourTimeouts = [];
  let uiFrameSkip = 0;

  function formatTime() {
    const now = new Date();
    return now.toTimeString().split(' ')[0];
  }

  function addFeedItem(type, message) {
    const item = document.createElement('div');
    item.className = `feed-item ${type}`;
    item.innerHTML = `<span class="feed-time">${formatTime()}</span><span class="feed-msg">${message}</span>`;
    alertFeed.prepend(item);
    // Keep feed tidy
    while (alertFeed.children.length > 30) {
      alertFeed.removeChild(alertFeed.lastChild);
    }
  }

  function setNarrator(tag, html, styleClass = '') {
    narratorTag.textContent = tag;
    narratorTag.className = `narrator-tag ${styleClass}`;
    narratorText.innerHTML = html;
  }

  function clearTour() {
    tourTimeouts.forEach((id) => clearTimeout(id));
    tourTimeouts = [];
    document.querySelectorAll('.scen-btn').forEach((b) => b.classList.remove('active'));
    activeScenarioId = null;
  }

  function highlightScenarioBtn(btnId) {
    document.querySelectorAll('.scen-btn').forEach((b) => b.classList.remove('active'));
    const el = document.getElementById(btnId);
    if (el) el.classList.add('active');
    activeScenarioId = btnId;
  }

  // Instantiate the 60fps Library Simulation Engine
  const sim = new LibrarySimulation(canvas, {
    onSectionSelect: (secId) => {
      syncSectionTabs(secId);
      updateInspectorUI();
    },
    onAcToggle: (on) => {
      syncAcButton(on);
      if (on) {
        setNarrator(
          '❄️ AC HUM FILTERED',
          'Central <strong>AC Unit ON (66 dB background hum)</strong>! Fixed <code>&gt;65 dB</code> &amp; <code>max()</code> fail immediately — watch our <strong>ESP32 Adaptive Floor</strong> slide the threshold to <strong>72.5 dB</strong> &amp; <strong>KNN</strong> ignore AC while still catching anyone who talks!'
        );
      } else {
        setNarrator(
          '❄️ AC UNIT OFF',
          'Central AC turned OFF. ESP32 Adaptive Noise Floor automatically returns to <strong>46 dB</strong> (Threshold → <strong>65.0 dB</strong>).'
        );
      }
    },
    onAlert: (info) => {
      totalAlertsCount++;
      // Count cross-talk false alarms prevented by KNN
      const crossTalkPrevented = Math.max(0, info.naiveTables.length - info.tables.length);
      if (crossTalkPrevented > 0) {
        totalBlockedCount += crossTalkPrevented;
      }
      const tblNames = info.tables.map((n) => `Table ${n}`).join(' & ');
      const extraNote =
        crossTalkPrevented > 0
          ? ` (Filtered ${crossTalkPrevented} cross-talk neighbor${crossTalkPrevented > 1 ? 's' : ''})`
          : '';
      addFeedItem(
        'alert',
        `<strong>ALERT: Section ${info.sectionId} — ${tblNames}</strong> | ${info.maxDb} dB | Sustained &gt; 5s${extraNote}`
      );
      updateKpis();
    },
    onEvent: (type, msg) => {
      if (type === 'success' || type === 'knn') {
        if (msg.includes('Auto-ignored') || msg.includes('EXTERNAL AMBIENT')) {
          totalBlockedCount++;
          updateKpis();
        }
      }
      addFeedItem(type, msg);
    },
    onTick: () => {
      uiFrameSkip++;
      if (uiFrameSkip % 4 === 0) {
        updateInspectorUI();
        updateGlobalBanner();
      }
    },
  });

  function updateKpis() {
    kpiAlerts.textContent = String(totalAlertsCount);
    kpiIgnored.textContent = String(totalBlockedCount);
  }

  function syncAcButton(on) {
    btnAcUnit.textContent = on ? '❄️ AC Unit: ON (66 dB)' : '❄️ AC Unit: OFF';
    btnAcUnit.classList.toggle('ac-on', on);
  }

  function syncSectionTabs(secId) {
    document.querySelectorAll('.sec-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.sec === secId);
    });
  }

  function updateGlobalBanner() {
    const alerted = sim.sections.filter((s) => s.alertActive);
    const counting = sim.sections.filter((s) => !s.alertActive && s.aboveThresholdTimer > 0.2);
    let redLedCount = 0;
    sim.sections.forEach((s) => {
      s.tables.forEach((t) => {
        if (t.ledState === 'RED') redLedCount++;
      });
    });
    kpiActive.textContent = `${redLedCount} / 16`;

    if (alerted.length > 0) {
      const s = alerted[0];
      const tbls = s.alertTables.map((i) => `Table ${s.tableNums[i]}`).join(' & ');
      const db = s.lastPrediction ? Math.round(s.lastPrediction.maxDb) : 75;
      globalAlertBanner.className = 'global-status alert';
      globalAlertText.textContent = `ALERT: SECTION ${s.id} — ${tbls.toUpperCase()} | ${db} dB | SUSTAINED > 5s`;
    } else if (counting.length > 0) {
      const s = counting[0];
      globalAlertBanner.className = 'global-status timer';
      globalAlertText.textContent = `SECTION ${s.id} > ${s.dynamicThreshold.toFixed(0)} dB — VERIFYING 5s TIMER (${s.aboveThresholdTimer.toFixed(1)}s / 5.0s)`;
    } else if (sim.acUnitOn) {
      globalAlertBanner.className = 'global-status quiet';
      globalAlertText.textContent = `❄️ AC ON (66 dB) • ADAPTIVE THR: ${sim.sections[0].dynamicThreshold.toFixed(1)} dB • 0 FALSE ALARMS`;
    } else {
      globalAlertBanner.className = 'global-status quiet';
      globalAlertText.textContent = 'ALL 4 SECTIONS QUIET • THRESHOLD > 65 dB FOR > 5s';
    }
  }

  function updateInspectorUI() {
    const sec = sim.getSection(sim.selectedSectionId) || sim.sections[0];
    const pred = sec.lastPrediction;
    if (!pred) return;

    // 1. Live 4-number Wi-Fi Vector + Adaptive Noise Floor Readout
    liveVectorCode.textContent = `Sec ${sec.id}: [${pred.readings.map((v) => Math.round(v)).join(', ')}]`;
    floorVal.textContent = `${sec.adaptiveFloor.toFixed(1)} dB`;
    dynThrVal.textContent = `${sec.dynamicThreshold.toFixed(1)} dB`;
    adaptiveStrip.classList.toggle('ac-active', sim.acUnitOn);

    // 2. Render / update 4 sensor bars with live sliding dynamic threshold marker
    if (sensorBarsEl.children.length !== 4) {
      sensorBarsEl.innerHTML = sec.tables
        .map(
          (t) => `
          <div class="sbar-row">
            <span class="sbar-lbl">T${t.globalNum}</span>
            <div class="sbar-track">
              <div class="sbar-fill" style="width: 15%"></div>
              <div class="sbar-dyn-marker" title="ESP32 Dynamic Adaptive Threshold"></div>
            </div>
            <span class="sbar-val">46.0</span>
          </div>`
        )
        .join('');
    }

    const dynPct = Math.max(5, Math.min(98, ((sec.dynamicThreshold - 40) / 45) * 100));

    sec.tables.forEach((t, i) => {
      const row = sensorBarsEl.children[i];
      const lbl = row.querySelector('.sbar-lbl');
      const fill = row.querySelector('.sbar-fill');
      const marker = row.querySelector('.sbar-dyn-marker');
      const val = row.querySelector('.sbar-val');

      lbl.textContent = `T${t.globalNum}`;
      const pct = Math.max(4, Math.min(100, ((t.smoothedDb - 40) / 45) * 100));
      fill.style.width = `${pct.toFixed(1)}%`;
      if (marker) marker.style.left = `${dynPct.toFixed(1)}%`;

      if (t.ledState === 'RED') {
        fill.style.background = '#ef4444';
        val.style.color = '#fca5a5';
      } else if (t.isCrossTalkFiltered) {
        fill.style.background = '#10b981';
        val.style.color = '#6ee7b7';
      } else if (t.smoothedDb - t.bias > sec.dynamicThreshold) {
        fill.style.background = '#f59e0b';
        val.style.color = '#fde047';
      } else {
        fill.style.background = '#38bdf8';
        val.style.color = sim.acUnitOn ? '#7dd3fc' : '#cbd5e1';
      }
      val.textContent = `${t.smoothedDb.toFixed(1)} dB`;
    });

    // 3. Compare Naive Threshold (>65 dB) vs Plain max() vs Tiny KNN
    const fmtTables = (arr) => (arr.length ? arr.map((n) => `T${n}`).join(', ') : 'Quiet');

    // Naive > 65 dB
    if (pred.naiveGlobalTables.length === 0) {
      cmpNaiveVal.className = 'cmp-badge';
      cmpNaiveVal.textContent = 'Quiet (0 Alerts)';
    } else if (pred.isAmbient) {
      cmpNaiveVal.className = 'cmp-badge wrong';
      cmpNaiveVal.textContent = `${fmtTables(pred.naiveGlobalTables)} (ALL FALSE!)`;
    } else if (pred.naiveGlobalTables.length > pred.knnGlobalTables.length) {
      const extra = pred.naiveGlobalTables.length - pred.knnGlobalTables.length;
      cmpNaiveVal.className = 'cmp-badge wrong';
      cmpNaiveVal.textContent = `${fmtTables(pred.naiveGlobalTables)} (${extra} False!)`;
    } else {
      cmpNaiveVal.className = 'cmp-badge warn';
      cmpNaiveVal.textContent = fmtTables(pred.naiveGlobalTables);
    }

    // Plain max()
    if (pred.plainMaxGlobalTables.length === 0) {
      cmpMaxVal.className = 'cmp-badge';
      cmpMaxVal.textContent = 'Quiet (0 Alerts)';
    } else if (pred.isAmbient) {
      cmpMaxVal.className = 'cmp-badge wrong';
      cmpMaxVal.textContent = `Blames T${pred.plainMaxGlobalTables[0]} (WRONG!)`;
    } else if (pred.isDual) {
      cmpMaxVal.className = 'cmp-badge wrong';
      cmpMaxVal.textContent = `Only T${pred.plainMaxGlobalTables[0]} (Misses 2nd!)`;
    } else if (
      pred.knnGlobalTables.length === 1 &&
      pred.plainMaxGlobalTables[0] !== pred.knnGlobalTables[0]
    ) {
      cmpMaxVal.className = 'cmp-badge wrong';
      cmpMaxVal.textContent = `Blames T${pred.plainMaxGlobalTables[0]} (DRIFT ERR!)`;
    } else {
      cmpMaxVal.className = 'cmp-badge warn';
      cmpMaxVal.textContent = `Table ${pred.plainMaxGlobalTables[0]}`;
    }

    // Tiny KNN (k=3)
    if (pred.label === 'QUIET') {
      cmpKnnVal.className = 'cmp-badge knn-win';
      cmpKnnVal.textContent = 'Quiet (All Green)';
      cmpKnnSub.textContent = 'Calibrated 4-vector match';
    } else if (pred.isAmbient) {
      cmpKnnVal.className = 'cmp-badge knn-ambient';
      cmpKnnVal.textContent = 'AMBIENT → IGNORED';
      cmpKnnSub.textContent = 'Uniform corridor/AC pattern detected!';
    } else if (pred.isDual) {
      cmpKnnVal.className = 'cmp-badge knn-alert';
      cmpKnnVal.textContent = `BOTH: ${fmtTables(pred.knnGlobalTables)}`;
      cmpKnnSub.textContent = 'Multi-table simultaneous talk localized!';
    } else {
      const drifted =
        pred.plainMaxGlobalTables.length === 1 &&
        pred.plainMaxGlobalTables[0] !== pred.knnGlobalTables[0];
      cmpKnnVal.className = 'cmp-badge knn-alert';
      cmpKnnVal.textContent = `ONLY Table ${pred.knnGlobalTables[0]}`;
      cmpKnnSub.textContent = drifted
        ? 'Corrected sensor sensitivity drift!'
        : 'Cross-talk spillover filtered out!';
    }

    // Nearest neighbor transparency
    if (pred.nearest && pred.nearest.length > 0) {
      const top = pred.nearest[0];
      nnDist.textContent = `d = ${top.dist} (${top.label})`;
    }
    nnConf.textContent = `${pred.confidence}%`;
  }

  /* ==================== EVALUATOR DEMO SCENARIOS ==================== */

  function runCrossTalkScenario() {
    clearTour();
    highlightScenarioBtn('scenCrossTalk');
    sim.resetAll(true);
    sim.selectSection('A');
    sim.toggleTableTalking('A', 1, true, 76.5); // Table 2 talks loudly
    setNarrator(
      'SCENARIO 1 • CROSS-TALK',
      'Someone talks at <strong>Section A — Table 2 (76 dB)</strong>. Watch acoustic waves spill into T1 &amp; T3 (&gt;65 dB). After the <strong>5s timer</strong>, Tiny KNN isolates <strong>ONLY Table 2</strong> — T1 &amp; T3 stay GREEN!'
    );
  }

  function runBookDropScenario() {
    clearTour();
    highlightScenarioBtn('scenBookDrop');
    sim.resetAll(true);
    sim.selectSection('A');
    sim.triggerBookDrop('A', 0, 'Book Drop');
    setNarrator(
      'SCENARIO 2 • 5s FILTER',
      'A heavy <strong>Book Drop (82 dB spike)</strong> hits <strong>Section A — Table 1</strong> for 1.6s. Watch the amber 5-second <code>millis()</code> ring start counting, then <strong>automatically cancel &amp; stay GREEN</strong> (no AI needed!)'
    );
  }

  function runAmbientScenario() {
    clearTour();
    highlightScenarioBtn('scenAmbient');
    sim.resetAll(true);
    sim.selectSection('B');
    sim.triggerAmbientNoise('B', true);
    setNarrator(
      'SCENARIO 3 • AMBIENT NOISE',
      'Corridor / AC fan noise washes uniformly over <strong>Section B (~68 dB on all 4 sensors)</strong>. Look right: <strong>Plain max() wrongly blames one table</strong>, while <strong>Tiny KNN classifies EXTERNAL AMBIENT → 0 false alarms!</strong>'
    );
  }

  function runDualTableScenario() {
    clearTour();
    highlightScenarioBtn('scenDualTable');
    sim.resetAll(true);
    sim.selectSection('C');
    sim.toggleTableTalking('C', 0, true, 75.5); // T9
    sim.toggleTableTalking('C', 3, true, 74.5); // T12
    setNarrator(
      'SCENARIO 4 • DUAL TABLES',
      '<strong>Table 9 &amp; Table 12</strong> in Section C talk simultaneously! <strong>Plain max() misses Table 12 completely</strong>, while <strong>Tiny KNN locks onto BOTH tables</strong> with dual Admin control beams!'
    );
  }

  function runSensorDriftScenario() {
    clearTour();
    highlightScenarioBtn('scenSensorDrift');
    sim.resetAll(true);
    sim.selectSection('D');
    // Table 14 talks at 74 dB true -> T14 reads ~70.5 dB (-3.5 drift), T13 reads ~71.8 dB (+5.0 drift)!
    sim.toggleTableTalking('D', 1, true, 74.0);
    setNarrator(
      'SCENARIO 5 • SENSOR DRIFT',
      'Cheap hardware drift in <strong>Section D</strong>: Sensor T13 reads <strong>+5 dB hot</strong> while someone talks at <strong>Table 14</strong>! Watch <strong>Plain max() get FOOLED into blaming T13</strong>, while calibrated <strong>Tiny KNN locks onto Table 14!</strong>'
    );
  }

  function runAutoTour() {
    if (activeScenarioId === 'scenAutoTour') {
      clearTour();
      sim.resetAll(true);
      setNarrator('TOUR STOPPED', 'Auto-Demo Tour stopped. Click any table or scenario to explore freely.');
      return;
    }

    clearTour();
    highlightScenarioBtn('scenAutoTour');
    // Speed up slightly to 1.4x during Auto-Tour so evaluators see all 5 scenarios snappily
    const stepMs = (sec) => (sec * 1000) / sim.timeScale;

    const schedule = (delaySec, fn) => {
      const id = setTimeout(fn, stepMs(delaySec));
      tourTimeouts.push(id);
    };

    // Stage 1: Book Drop (< 5s timer ignores it)
    sim.resetAll(true);
    sim.selectSection('A');
    setNarrator(
      'AUTO-TOUR 1/5',
      '<strong>Stage 1 — Transient Filter:</strong> Dropping a book at Section A — Table 1 (82 dB). Watch the ESP32 5-second <code>millis()</code> timer ignore it automatically!',
      'tour-tag'
    );
    sim.triggerBookDrop('A', 0, 'Book Drop');

    // Stage 2: Cross-Talk Isolation (Sec A -> T2)
    schedule(5.5, () => {
      sim.resetAll(true);
      sim.selectSection('A');
      sim.toggleTableTalking('A', 1, true, 76.5);
      setNarrator(
        'AUTO-TOUR 2/5',
        '<strong>Stage 2 — Cross-Talk Isolation:</strong> Sustained talking at <strong>Sec A — Table 2 (76 dB)</strong> spills into T1 &amp; T3. Watch Admin Hub receive Wi-Fi packets &amp; fire Red LED ONLY on Table 2!',
        'tour-tag'
      );
    });

    // Stage 2b: Auto-reset when quiet
    schedule(14.5, () => {
      sim.toggleTableTalking('A', 1, false);
      setNarrator(
        'AUTO-TOUR 2/5',
        '<strong>Auto-Reset Demo:</strong> Table 2 stops talking (≤ 65 dB) → Hardware LED automatically returns to <strong>GREEN</strong>!',
        'tour-tag'
      );
    });

    // Stage 3: Ambient Corridor Noise (Sec B)
    schedule(18.0, () => {
      sim.resetAll(true);
      sim.selectSection('B');
      sim.triggerAmbientNoise('B', true);
      setNarrator(
        'AUTO-TOUR 3/5',
        '<strong>Stage 3 — Why KNN beats max():</strong> Uniform Corridor/AC noise sweeps <strong>Section B (~68 dB)</strong>. Plain <code>max()</code> fails, but Tiny KNN classifies <strong>External Ambient</strong> → zero false alerts!',
        'tour-tag'
      );
    });

    // Stage 4: Dual Tables Talking (Sec C)
    schedule(26.5, () => {
      sim.resetAll(true);
      sim.selectSection('C');
      sim.toggleTableTalking('C', 0, true, 75.5);
      sim.toggleTableTalking('C', 3, true, 74.5);
      setNarrator(
        'AUTO-TOUR 4/5',
        '<strong>Stage 4 — Simultaneous Multi-Table Detection:</strong> <strong>Table 9 &amp; Table 12</strong> talk together. Plain <code>max()</code> misses T12, while Tiny KNN locks onto <strong>BOTH</strong> tables!',
        'tour-tag'
      );
    });

    // Stage 5: Uneven Sensor Drift (Sec D)
    schedule(36.0, () => {
      sim.resetAll(true);
      sim.selectSection('D');
      sim.toggleTableTalking('D', 1, true, 74.0);
      setNarrator(
        'AUTO-TOUR 5/5',
        '<strong>Stage 5 — Hardware Sensor Drift Calibration:</strong> Talking at <strong>Table 14</strong> while cheap Sensor T13 drifts +5 dB higher. Plain <code>max()</code> wrongly blames T13 — calibrated Tiny KNN nails <strong>Table 14</strong>!',
        'tour-tag'
      );
    });

    // Tour Complete
    schedule(46.0, () => {
      clearTour();
      sim.resetAll(true);
      setNarrator(
        'TOUR COMPLETE',
        '✅ All 5 capabilities demonstrated! Click any <strong>Table (T1–T16)</strong> or any Scenario button to test interactively for evaluator Q&amp;A.'
      );
    });
  }

  /* ==================== EVENT BINDINGS ==================== */

  document.getElementById('scenAutoTour').addEventListener('click', () => {
    if (window.soundFX) window.soundFX.playClick();
    runAutoTour();
  });
  document.getElementById('scenCrossTalk').addEventListener('click', () => {
    if (window.soundFX) window.soundFX.playClick();
    runCrossTalkScenario();
  });
  document.getElementById('scenBookDrop').addEventListener('click', () => {
    if (window.soundFX) window.soundFX.playClick();
    runBookDropScenario();
  });
  document.getElementById('scenAmbient').addEventListener('click', () => {
    if (window.soundFX) window.soundFX.playClick();
    runAmbientScenario();
  });
  document.getElementById('scenDualTable').addEventListener('click', () => {
    if (window.soundFX) window.soundFX.playClick();
    runDualTableScenario();
  });
  document.getElementById('scenSensorDrift').addEventListener('click', () => {
    if (window.soundFX) window.soundFX.playClick();
    runSensorDriftScenario();
  });

  // Section inspector tabs
  document.querySelectorAll('.sec-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      sim.selectSection(btn.dataset.sec);
      if (window.soundFX) window.soundFX.playClick();
    });
  });

  // Central AC Unit Toggle (66 dB background hum + ESP32 Adaptive Noise Floor)
  btnAcUnit.addEventListener('click', () => {
    sim.toggleAcUnit();
    if (window.soundFX) window.soundFX.playClick();
  });

  // Speed selector (cycles 0.5x -> 1.0x -> 2.0x -> 0.25x)
  const speedSteps = [0.25, 0.5, 1.0, 2.0];
  btnSpeed.addEventListener('click', () => {
    const idx = speedSteps.indexOf(sim.timeScale);
    const next = speedSteps[(idx + 1) % speedSteps.length];
    sim.timeScale = next;
    btnSpeed.textContent = `⚡ Speed: ${next}x`;
    btnSpeed.classList.toggle('active', next !== 1.0);
    if (window.soundFX) window.soundFX.playClick();
  });

  // Sound FX toggle
  btnSound.addEventListener('click', () => {
    const on = window.soundFX.toggle();
    btnSound.textContent = on ? '🔊 Sound: ON' : '🔇 Sound: OFF';
    btnSound.classList.toggle('active', on);
  });

  // Reset button
  btnReset.addEventListener('click', () => {
    clearTour();
    if (sim.acUnitOn) sim.toggleAcUnit(false);
    sim.resetAll(false);
    setNarrator(
      'LIVE DIGITAL TWIN',
      'All 16 tables silenced &amp; reset to GREEN. Click any table or launch a Viva Demo Scenario below!'
    );
    if (window.soundFX) window.soundFX.playClick();
  });

  // Clear log
  btnClearLog.addEventListener('click', () => {
    alertFeed.innerHTML = '';
    totalAlertsCount = 0;
    totalBlockedCount = 0;
    updateKpis();
  });

  // Voice Volume slider
  talkVolSlider.addEventListener('input', (e) => {
    const val = Number(e.target.value);
    sim.talkVolumeDb = val;
    talkVolVal.textContent = `${val} dB`;
    // Also update any currently talking tables in real time
    sim.sections.forEach((s) =>
      s.tables.forEach((t) => {
        if (t.talking) t.talkDb = val;
      })
    );
  });

  // Python/ESP32 Code Modal
  btnCodeModal.addEventListener('click', () => {
    codeModal.classList.remove('hidden');
    if (window.soundFX) window.soundFX.playClick();
  });
  btnCloseModal.addEventListener('click', () => codeModal.classList.add('hidden'));
  codeModal.addEventListener('click', (e) => {
    if (e.target === codeModal) codeModal.classList.add('hidden');
  });

  window.addEventListener('resize', () => sim.resize());

  // Start the 60fps simulation loop!
  sim.start();
})();
