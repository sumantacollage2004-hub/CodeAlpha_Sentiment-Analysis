/* ═══════════════════════════════════════════
   SentiScope — app.js
   Claude API-powered sentiment analysis
═══════════════════════════════════════════ */

// ── State ──────────────────────────────────
const state = {
  history: [],
  emotionTotals: {},
  counts: { positive: 0, neutral: 0, negative: 0 }
};

// ── DOM Refs ───────────────────────────────
const $ = id => document.getElementById(id);
const mainInput      = $('main-input');
const analyzeBtn     = $('analyze-btn');
const clearBtn       = $('clear-btn');
const charCount      = $('char-count');
const placeholder    = $('placeholder');
const resultsContent = $('results-content');
const loadingState   = $('loading-state');
const batchInput     = $('batch-input');
const batchAnalyzeBtn= $('batch-analyze-btn');
const batchCount     = $('batch-count');

// ── Tab Navigation ──────────────────────────
document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
    if (btn.dataset.tab === 'dashboard') updateDashboard();
  });
});

// ── Source Pills ────────────────────────────
const srcSamples = {
  amazon: "I purchased this blender two months ago and I'm thoroughly impressed. It handles everything from smoothies to soups with ease. The noise level is reasonable and cleanup is a breeze. Highly recommended for anyone looking for a reliable kitchen appliance.",
  social: "Can't believe how bad the traffic is today 😤 Been stuck for 45 mins already. At least my podcast playlist is 🔥 #commute #mondayvibes",
  news:   "Global markets edged lower on Tuesday as investors weighed mixed economic signals, with energy stocks declining sharply amid falling oil prices while technology shares showed modest gains ahead of key earnings reports.",
  custom: ""
};
document.querySelectorAll('.src-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.src-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    if (btn.dataset.src !== 'custom') mainInput.value = srcSamples[btn.dataset.src];
    updateCharCount();
  });
});

// ── Sample Chips ────────────────────────────
document.querySelectorAll('.sample-chip').forEach(chip => {
  chip.addEventListener('click', () => {
    mainInput.value = chip.dataset.text;
    updateCharCount();
  });
});

// ── Char Count ──────────────────────────────
function updateCharCount() {
  const len = mainInput.value.length;
  charCount.textContent = `${len} character${len !== 1 ? 's' : ''}`;
}
mainInput.addEventListener('input', updateCharCount);

// Batch line count
batchInput.addEventListener('input', () => {
  const lines = batchInput.value.split('\n').filter(l => l.trim()).length;
  batchCount.textContent = `${lines} line${lines !== 1 ? 's' : ''}`;
});

// ── Clear ───────────────────────────────────
clearBtn.addEventListener('click', () => {
  mainInput.value = '';
  updateCharCount();
  placeholder.classList.remove('hidden');
  resultsContent.classList.add('hidden');
  loadingState.classList.add('hidden');
});

// ── ANALYZE (Single) ────────────────────────
analyzeBtn.addEventListener('click', async () => {
  const text = mainInput.value.trim();
  if (!text) { flashInput(); return; }
  await runAnalysis(text);
});

function flashInput() {
  mainInput.style.borderColor = 'rgba(239,68,68,.5)';
  setTimeout(() => mainInput.style.borderColor = '', 800);
}

async function runAnalysis(text) {
  // Show loading
  placeholder.classList.add('hidden');
  resultsContent.classList.add('hidden');
  loadingState.classList.remove('hidden');
  analyzeBtn.disabled = true;

  try {
    const result = await callClaudeAPI(text);
    renderResults(result, text);

    // Save to history
    state.history.unshift({ text: text.slice(0, 80), sentiment: result.sentiment, time: new Date() });
    state.counts[result.sentiment] = (state.counts[result.sentiment] || 0) + 1;
    // Accumulate emotions
    (result.emotions || []).forEach(e => {
      state.emotionTotals[e.name] = (state.emotionTotals[e.name] || 0) + 1;
    });
  } catch (err) {
    showError(err.message);
  } finally {
    analyzeBtn.disabled = false;
    loadingState.classList.add('hidden');
  }
}

// ── ANALYZE (Batch) ─────────────────────────
batchAnalyzeBtn.addEventListener('click', async () => {
  const lines = batchInput.value.split('\n').map(l => l.trim()).filter(Boolean);
  if (!lines.length) return;

  batchAnalyzeBtn.disabled = true;
  batchAnalyzeBtn.querySelector('.btn-text').textContent = 'Analyzing...';

  const area = $('batch-results-area');
  area.innerHTML = '<div class="loading-state" style="border:none;background:none;padding:1.5rem 0"><div class="loader-ring"></div></div>';

  const results = [];
  for (const line of lines) {
    try {
      const r = await callClaudeAPI(line);
      results.push({ text: line, ...r });
      state.counts[r.sentiment] = (state.counts[r.sentiment] || 0) + 1;
      state.history.unshift({ text: line.slice(0, 80), sentiment: r.sentiment });
    } catch (e) {
      results.push({ text: line, sentiment: 'neutral', confidence: 0, error: true });
    }
  }

  renderBatchResults(results);
  batchAnalyzeBtn.disabled = false;
  batchAnalyzeBtn.querySelector('.btn-text').textContent = 'Analyze All';
});

// ── Claude API Call ──────────────────────────
async function callClaudeAPI(text) {
  const systemPrompt = `You are an expert NLP sentiment analysis engine. Analyze text and respond ONLY with valid JSON, no markdown, no extra text.

Return this exact JSON structure:
{
  "sentiment": "positive"|"negative"|"neutral"|"mixed",
  "confidence": <0-100 integer>,
  "score": <0-100 integer where 0=most negative, 50=neutral, 100=most positive>,
  "emotions": [
    {"name": "<emotion>", "intensity": <0-100>, "color": "<hex color>"},
    ...up to 6 emotions
  ],
  "phrases": [
    {"text": "<key phrase>", "polarity": "pos"|"neg"|"neu"},
    ...up to 8 phrases
  ],
  "insight": "<2-3 sentence strategic insight about this content's implications for marketing, product, or social strategy>"
}

Emotions to detect from: joy, trust, anticipation, surprise, fear, sadness, disgust, anger, excitement, satisfaction, frustration, confusion, gratitude, disappointment, enthusiasm.
Colors: joy=#f59e0b, trust=#22c55e, anticipation=#60a5fa, surprise=#a78bfa, fear=#f97316, sadness=#64748b, disgust=#84cc16, anger=#ef4444, excitement=#ec4899, satisfaction=#14b8a6, frustration=#f97316, confusion=#94a3b8, gratitude=#22c55e, disappointment=#ef4444, enthusiasm=#f59e0b.`;

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 1000,
      system: systemPrompt,
      messages: [{ role: 'user', content: `Analyze this text:\n\n${text}` }]
    })
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.error?.message || `API error ${response.status}`);
  }

  const data = await response.json();
  const raw = data.content.map(c => c.text || '').join('');
  const clean = raw.replace(/```json|```/g, '').trim();
  return JSON.parse(clean);
}

// ── Render Results ───────────────────────────
function renderResults(result, text) {
  const { sentiment, confidence, score, emotions, phrases, insight } = result;

  // Badge
  const badge = $('verdict-badge');
  badge.textContent = sentiment.toUpperCase();
  badge.className = `verdict-badge ${sentiment}`;

  // Emoji
  const emojiMap = { positive: '😊', negative: '😠', neutral: '😐', mixed: '🤔' };
  $('verdict-emoji').textContent = emojiMap[sentiment] || '🔍';

  // Score bar
  $('score-fill').style.width = `${score || 50}%`;

  // Confidence
  $('confidence-pct').textContent = `${confidence}%`;

  // Emotions
  const grid = $('emotions-grid');
  grid.innerHTML = '';
  (emotions || []).forEach(e => {
    const div = document.createElement('div');
    div.className = 'emotion-item';
    div.innerHTML = `
      <span class="emotion-name">${e.name}</span>
      <div class="emotion-bar">
        <div class="emotion-bar-fill" style="width:0%;background:${e.color}" data-target="${e.intensity}"></div>
      </div>
      <span class="emotion-pct" style="color:${e.color}">${e.intensity}%</span>`;
    grid.appendChild(div);
  });
  // Animate bars
  requestAnimationFrame(() => {
    grid.querySelectorAll('.emotion-bar-fill').forEach(bar => {
      bar.style.width = bar.dataset.target + '%';
    });
  });

  // Phrases
  const phrasesList = $('phrases-list');
  phrasesList.innerHTML = '';
  (phrases || []).forEach(p => {
    const span = document.createElement('span');
    span.className = `phrase-tag ${p.polarity}`;
    const icon = p.polarity === 'pos' ? '↑' : p.polarity === 'neg' ? '↓' : '→';
    span.textContent = `${icon} ${p.text}`;
    phrasesList.appendChild(span);
  });

  // Insight
  $('insight-text').textContent = insight || '—';

  // Show
  resultsContent.classList.remove('hidden');
}

// ── Render Batch ─────────────────────────────
function renderBatchResults(results) {
  const area = $('batch-results-area');
  area.innerHTML = '';

  const summary = { positive: 0, negative: 0, neutral: 0, mixed: 0 };
  results.forEach(r => summary[r.sentiment] = (summary[r.sentiment] || 0) + 1);

  // Summary strip
  const strip = document.createElement('div');
  strip.style.cssText = 'display:flex;gap:.5rem;margin-bottom:1rem;flex-wrap:wrap';
  ['positive','negative','neutral','mixed'].forEach(s => {
    if (!summary[s]) return;
    const tag = document.createElement('span');
    tag.className = `batch-row-badge ${s}`;
    tag.textContent = `${summary[s]} ${s}`;
    strip.appendChild(tag);
  });
  area.appendChild(strip);

  results.forEach((r, i) => {
    const row = document.createElement('div');
    row.className = 'batch-row';
    row.innerHTML = `
      <span class="batch-row-num">${String(i+1).padStart(2,'0')}</span>
      <span class="batch-row-text" title="${r.text}">${r.text}</span>
      <span class="batch-row-badge ${r.sentiment}">${r.sentiment.toUpperCase()}</span>`;
    area.appendChild(row);
  });
}

// ── Show Error ───────────────────────────────
function showError(msg) {
  placeholder.classList.remove('hidden');
  placeholder.innerHTML = `
    <div class="placeholder-icon" style="color:#ef4444">✕</div>
    <p style="color:#ef4444;font-family:var(--mono);font-size:.8rem">${msg}</p>
    <p style="font-size:.75rem;color:var(--text-muted)">Please check your API key / network and try again.</p>`;
}

// ── Dashboard Update ─────────────────────────
function updateDashboard() {
  const total = state.history.length;
  $('stat-total-num').textContent = total;
  $('stat-pos-num').textContent = state.counts.positive || 0;
  $('stat-neu-num').textContent = state.counts.neutral  || 0;
  $('stat-neg-num').textContent = state.counts.negative || 0;

  // Donut
  const circ = 2 * Math.PI * 60; // 377
  const pos = ((state.counts.positive || 0) / Math.max(total, 1)) * circ;
  const neu = ((state.counts.neutral  || 0) / Math.max(total, 1)) * circ;
  const neg = ((state.counts.negative || 0) / Math.max(total, 1)) * circ;

  const posEl = $('donut-pos'), neuEl = $('donut-neu'), negEl = $('donut-neg');
  posEl.style.strokeDasharray = `${pos} ${circ}`;
  posEl.style.strokeDashoffset = 0;
  neuEl.style.strokeDasharray = `${neu} ${circ}`;
  neuEl.style.strokeDashoffset = -pos;
  negEl.style.strokeDasharray = `${neg} ${circ}`;
  negEl.style.strokeDashoffset = -(pos + neu);

  // History
  const histList = $('history-list');
  histList.innerHTML = '';
  if (!state.history.length) {
    histList.innerHTML = '<div class="placeholder-state" style="padding:1.5rem 0;border:none"><p style="font-size:.8rem">No analyses yet.</p></div>';
  } else {
    state.history.slice(0, 20).forEach(item => {
      const div = document.createElement('div');
      div.className = 'history-item';
      div.innerHTML = `
        <span class="history-snippet">${item.text}${item.text.length >= 80 ? '…' : ''}</span>
        <span class="history-sentiment ${item.sentiment}">${item.sentiment}</span>`;
      histList.appendChild(div);
    });
  }

  // Top emotions
  const topEl = $('top-emotions');
  topEl.innerHTML = '';
  const sorted = Object.entries(state.emotionTotals).sort((a,b) => b[1]-a[1]).slice(0, 8);
  if (!sorted.length) {
    topEl.innerHTML = '<div class="placeholder-state" style="padding:1rem 0;border:none"><p style="font-size:.8rem">No emotions logged yet.</p></div>';
  } else {
    const max = sorted[0][1];
    sorted.forEach(([name, count]) => {
      const div = document.createElement('div');
      div.className = 'top-emotion-bar';
      div.innerHTML = `
        <span class="top-emotion-name">${name}</span>
        <div class="top-emotion-track"><div class="top-emotion-fill" style="width:${(count/max*100).toFixed(0)}%"></div></div>
        <span class="top-emotion-count">${count}</span>`;
      topEl.appendChild(div);
    });
  }
}

// ── Init ─────────────────────────────────────
updateCharCount();