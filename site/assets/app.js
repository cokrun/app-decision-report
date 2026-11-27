// site/assets/app.js
(function () {
  'use strict';

  // Mobile glass navigation toggle
  const navToggle = document.getElementById('nav-toggle');
  const navLinks = document.getElementById('nav-links');
  if (navToggle && navLinks) {
    navToggle.addEventListener('click', function () {
      const isOpen = navLinks.classList.toggle('open');
      navToggle.setAttribute('aria-expanded', String(isOpen));
    });
  }

  // Interactive specular pointer sheen on frosted glass cards
  const glassCards = document.querySelectorAll('.card');
  glassCards.forEach(function (card) {
    card.addEventListener('mousemove', function (event) {
      const rect = card.getBoundingClientRect();
      const relX = Math.round(event.clientX - rect.left);
      const relY = Math.round(event.clientY - rect.top);
      card.style.setProperty('--glow-x', relX + 'px');
      card.style.setProperty('--glow-y', relY + 'px');
    });
  });

  // Copy-to-clipboard buttons for MCP schemas and skill.md snippets
  const copyButtons = document.querySelectorAll('[data-copy-target]');
  copyButtons.forEach(function (button) {
    button.addEventListener('click', function () {
      const targetId = button.getAttribute('data-copy-target');
      if (!targetId) {
        return;
      }
      const codeEl = document.getElementById(targetId);
      if (!codeEl) {
        return;
      }
      const originalLabel = button.textContent || 'Copy';
      const textToCopy = codeEl.textContent || '';

      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(textToCopy).then(
          function () {
            button.textContent = 'Copied!';
            setTimeout(function () {
              button.textContent = originalLabel;
            }, 1800);
          },
          function (clipErr) {
            console.error('Clipboard write failed:', clipErr);
            button.textContent = 'Select manually';
          }
        );
      } else {
        button.textContent = 'Select manually';
      }
    });
  });

  // Deterministic Weighted Score & Overrule Simulator (Interactive Educational Preview)
  const simRoot = document.getElementById('adr-simulator');
  if (!simRoot) {
    return;
  }

  const weights = {
    p1: 30,
    p2: 25,
    p3: 25,
    p4: 20,
  };

  const sliders = {
    p1: document.getElementById('sim-p1'),
    p2: document.getElementById('sim-p2'),
    p3: document.getElementById('sim-p3'),
    p4: document.getElementById('sim-p4'),
  };

  const labels = {
    p1: document.getElementById('sim-p1-val'),
    p2: document.getElementById('sim-p2-val'),
    p3: document.getElementById('sim-p3-val'),
    p4: document.getElementById('sim-p4-val'),
  };

  const chkBlocker = document.getElementById('sim-toggle-blocker');
  const chkContradiction = document.getElementById('sim-toggle-contradiction');
  const chkInsufficient = document.getElementById('sim-toggle-insufficient');

  const verdictPanel = document.getElementById('sim-verdict-panel');
  const verdictBadge = document.getElementById('sim-verdict-badge');
  const scoreDisplay = document.getElementById('sim-score-display');
  const formulaBreakdown = document.getElementById('sim-formula-breakdown');
  const progressBar = document.getElementById('sim-progress-fill');
  const overruleBox = document.getElementById('sim-overrule-box');
  const overruleText = document.getElementById('sim-overrule-text');

  function recalculateSimulation() {
    if (
      !sliders.p1 ||
      !sliders.p2 ||
      !sliders.p3 ||
      !sliders.p4 ||
      !verdictPanel ||
      !verdictBadge ||
      !scoreDisplay ||
      !formulaBreakdown ||
      !progressBar ||
      !overruleBox ||
      !overruleText
    ) {
      return;
    }

    const e1 = Number(sliders.p1.value) / 100;
    const e2 = Number(sliders.p2.value) / 100;
    const e3 = chkInsufficient && chkInsufficient.checked ? null : Number(sliders.p3.value) / 100;
    const e4 = Number(sliders.p4.value) / 100;

    if (labels.p1) labels.p1.textContent = e1.toFixed(2) + ' (' + Math.round(weights.p1 * e1 * 10) / 10 + ' / 30 pts)';
    if (labels.p2) labels.p2.textContent = e2.toFixed(2) + ' (' + Math.round(weights.p2 * e2 * 10) / 10 + ' / 25 pts)';
    if (labels.p3) {
      labels.p3.textContent =
        e3 === null
          ? 'INSUFFICIENT_DATA (null)'
          : e3.toFixed(2) + ' (' + Math.round(weights.p3 * e3 * 10) / 10 + ' / 25 pts)';
    }
    if (labels.p4) labels.p4.textContent = e4.toFixed(2) + ' (' + Math.round(weights.p4 * e4 * 10) / 10 + ' / 20 pts)';

    if (sliders.p3) {
      sliders.p3.disabled = Boolean(chkInsufficient && chkInsufficient.checked);
    }

    const pts1 = weights.p1 * e1;
    const pts2 = weights.p2 * e2;
    const pts3 = e3 === null ? 0 : weights.p3 * e3;
    const pts4 = weights.p4 * e4;
    const evaluatedWeight = e3 === null ? 75 : 100;
    const rawTotal = Math.round((pts1 + pts2 + pts3 + pts4) * 100) / 100;

    const hasBlocker = Boolean(chkBlocker && chkBlocker.checked);
    const hasContradiction = Boolean(chkContradiction && chkContradiction.checked);
    const hasMissingMandatory = e3 === null;

    let status = 'READY';
    let panelClass = 'sim-verdict-panel status-ready';
    let badgeClass = 'lozenge lozenge-success';
    let overruleReason = '';

    if (hasBlocker) {
      status = 'BLOCKED_BY_EVIDENCE';
      panelClass = 'sim-verdict-panel status-blocked';
      badgeClass = 'lozenge lozenge-danger';
      overruleReason =
        'DETERMINISTIC OVERRULE (OPEN_HARD_BLOCKER_TICKET): Unresolved Jira issue ADP-1 [blocker, security] detected. Numeric score (' +
        rawTotal.toFixed(2) +
        '%) and AI advisory cannot override an open security hard blocker.';
    } else if (hasContradiction) {
      status = 'BLOCKED_BY_EVIDENCE';
      panelClass = 'sim-verdict-panel status-blocked';
      badgeClass = 'lozenge lozenge-danger';
      overruleReason =
        'DETERMINISTIC OVERRULE (CRITICAL_HIGH_CONTRADICTION): Confluence claims "Production Ready / Zero Blockers" while open defect risk tickets remain active in Jira.';
    } else if (hasMissingMandatory) {
      status = 'INSUFFICIENT_DATA';
      panelClass = 'sim-verdict-panel status-insufficient';
      badgeClass = 'lozenge lozenge-blue';
      overruleReason =
        'DETERMINISTIC INTERLOCK (MISSING_MANDATORY_EVIDENCE): Security & Privacy Posture (mandatory 25% gate) has zero verifiable Confluence/Jira artifacts. Evaluated weight capped at 75%.';
    } else if (rawTotal < 80) {
      status = 'NEEDS_WORK';
      panelClass = 'sim-verdict-panel status-needs-work';
      badgeClass = 'lozenge lozenge-warning';
    }

    verdictPanel.className = panelClass;
    verdictBadge.className = badgeClass;
    verdictBadge.textContent = status;
    scoreDisplay.textContent = rawTotal.toFixed(2) + '%';
    progressBar.style.width = Math.min(100, Math.max(0, rawTotal)) + '%';
    formulaBreakdown.textContent =
      'S_total = ' +
      pts1.toFixed(1) +
      ' + ' +
      pts2.toFixed(1) +
      ' + ' +
      (e3 === null ? 'N/A' : pts3.toFixed(1)) +
      ' + ' +
      pts4.toFixed(1) +
      ' = ' +
      rawTotal.toFixed(2) +
      '% (Evaluated Weight: ' +
      evaluatedWeight +
      '%)';

    if (overruleReason) {
      overruleBox.style.display = 'block';
      overruleText.textContent = overruleReason;
    } else {
      overruleBox.style.display = 'none';
      overruleText.textContent = '';
    }
  }

  Object.values(sliders).forEach(function (slider) {
    if (slider) {
      slider.addEventListener('input', recalculateSimulation);
    }
  });

  [chkBlocker, chkContradiction, chkInsufficient].forEach(function (chk) {
    if (chk) {
      chk.addEventListener('change', recalculateSimulation);
    }
  });

  // Scenario preset buttons
  const presetButtons = document.querySelectorAll('[data-sim-preset]');
  presetButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      const preset = btn.getAttribute('data-sim-preset');
      if (!sliders.p1 || !sliders.p2 || !sliders.p3 || !sliders.p4) {
        return;
      }
      if (preset === 'ready') {
        sliders.p1.value = '92';
        sliders.p2.value = '88';
        sliders.p3.value = '95';
        sliders.p4.value = '85';
        if (chkBlocker) chkBlocker.checked = false;
        if (chkContradiction) chkContradiction.checked = false;
        if (chkInsufficient) chkInsufficient.checked = false;
      } else if (preset === 'overrule') {
        sliders.p1.value = '95';
        sliders.p2.value = '92';
        sliders.p3.value = '90';
        sliders.p4.value = '90';
        if (chkBlocker) chkBlocker.checked = true;
        if (chkContradiction) chkContradiction.checked = true;
        if (chkInsufficient) chkInsufficient.checked = false;
      } else if (preset === 'insufficient') {
        sliders.p1.value = '85';
        sliders.p2.value = '84';
        sliders.p3.value = '0';
        sliders.p4.value = '80';
        if (chkBlocker) chkBlocker.checked = false;
        if (chkContradiction) chkContradiction.checked = false;
        if (chkInsufficient) chkInsufficient.checked = true;
      }
      recalculateSimulation();
    });
  });

  recalculateSimulation();
})();
