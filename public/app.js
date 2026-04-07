/**
 * Client-side entry: form handling, API calls, debate/synthesis rendering.
 */
const BUTTON_DEFAULT = 'Run Simulation';
const BUTTON_LOADING = 'Generating debate...';
const SPEAKER_PALETTE = [
  'speaker-blue',
  'speaker-green',
  'speaker-purple',
  'speaker-orange',
  'speaker-pink',
];
const HISTORY_KEY = 'simulation-history';
const MAX_HISTORY_ITEMS = 20;
const LOADING_TEXT_INITIAL =
  'AI personas are discussing your idea... This usually takes 10-20 seconds.';
const LOADING_TEXT_5S = 'Still thinking...';
const LOADING_TEXT_15S = 'Almost done...';

function isLocalStorageAvailable() {
  try {
    const probeKey = '__persona_feedback_storage_probe__';
    window.localStorage.setItem(probeKey, 'ok');
    window.localStorage.removeItem(probeKey);
    return true;
  } catch (err) {
    console.warn('storage: localStorage unavailable', {
      message: err?.message,
      name: err?.name,
    });
    return false;
  }
}

function getHistory(storageEnabled) {
  if (!storageEnabled) return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      console.warn('storage: expected history array, got other type');
      return [];
    }
    return parsed;
  } catch (err) {
    console.error('storage: failed to parse history', {
      message: err?.message,
      name: err?.name,
    });
    return [];
  }
}

function saveToHistory(simulation, storageEnabled) {
  if (!storageEnabled) return;
  try {
    const history = getHistory(storageEnabled);
    const next = [simulation, ...history].slice(0, MAX_HISTORY_ITEMS);
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch (err) {
    console.error('storage: failed to save simulation', {
      message: err?.message,
      id: simulation?.id,
    });
  }
}

function clearHistoryStorage(storageEnabled) {
  if (!storageEnabled) {
    console.warn('storage: clearHistory skipped because localStorage is unavailable');
    return;
  }
  try {
    window.localStorage.removeItem(HISTORY_KEY);
    window.__simulationHistory = [];
  } catch (err) {
    console.error('storage: failed to clear history', {
      message: err?.message,
      name: err?.name,
    });
  }
}

function buildSimulationRecord(productIdea, personas, debate, synthesis) {
  const safeIdea = (productIdea ?? '').trim();
  const ideaPreview =
    safeIdea.length > 100 ? `${safeIdea.slice(0, 100)}...` : safeIdea;

  return {
    id: Date.now(),
    timestamp: new Date().toLocaleString(),
    productIdea: ideaPreview,
    personas: personas
      .map((p) => p?.name?.trim())
      .filter((name) => typeof name === 'string' && name.length > 0),
    debate,
    synthesis,
  };
}

function truncateText(text, maxLength = 90) {
  const safe = (text ?? '').trim();
  return safe.length > maxLength ? `${safe.slice(0, maxLength)}...` : safe;
}

function loadSimulation(id, history, refs) {
  const selected = history.find((item) => Number(item?.id) === Number(id));
  if (!selected) {
    console.warn('history: simulation not found', { id });
    return;
  }

  displayDebate(selected.debate, refs.debateContainer);
  displaySynthesis(selected.synthesis, refs.synthesisContainer);
  refs.outputSection.classList.remove('hidden');
  refs.outputSection.setAttribute('aria-hidden', 'false');
  refs.outputSection.classList.add('output-visible');

  refs.historyList
    .querySelectorAll('.history-item')
    .forEach((el) =>
      el.classList.toggle('is-active', Number(el.dataset.id) === Number(id)),
    );
}

function renderHistory(history, refs) {
  refs.historyList.innerHTML = '';
  if (!Array.isArray(history) || history.length === 0) {
    const placeholder = document.createElement('p');
    placeholder.className = 'history-placeholder';
    placeholder.textContent = 'No simulations yet. Run your first one!';
    refs.historyList.appendChild(placeholder);
    window.__simulationHistory = [];
    return;
  }

  history.forEach((item) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'history-item';
    card.dataset.id = String(item.id);

    const idea = document.createElement('div');
    idea.className = 'history-item__idea';
    idea.textContent = truncateText(item.productIdea, 88);

    const meta = document.createElement('div');
    meta.className = 'history-item__meta';

    const when = document.createElement('span');
    when.textContent = item.timestamp ?? '';

    const count = document.createElement('span');
    const n = Array.isArray(item.personas) ? item.personas.length : 0;
    count.textContent = `${n} persona${n === 1 ? '' : 's'}`;

    meta.appendChild(when);
    meta.appendChild(count);
    card.appendChild(idea);
    card.appendChild(meta);
    card.addEventListener('click', () => loadSimulation(item.id, history, refs));
    refs.historyList.appendChild(card);
  });

  window.__simulationHistory = history;
}

function showInlineFormError(el, message) {
  if (!el) return;
  el.textContent = message;
  el.classList.remove('hidden');
}

function clearInlineFormError(el) {
  if (!el) return;
  el.textContent = '';
  el.classList.add('hidden');
}

function setStatus(el, message, variant) {
  if (!el) return;
  const safeMessage = message ?? '';
  el.classList.remove('status-loading', 'status-error', 'status-success');
  el.innerHTML = '';
  if (variant) {
    el.classList.add(`status-${variant}`);
  }

  if (!safeMessage) {
    return;
  }

  const content = document.createElement('div');
  content.className = 'status-content';

  if (variant === 'loading') {
    const spinner = document.createElement('span');
    spinner.className = 'status-spinner';
    spinner.setAttribute('aria-hidden', 'true');
    content.appendChild(spinner);
  }

  const text = document.createElement('span');
  text.className = 'status-text';
  text.textContent = safeMessage;
  content.appendChild(text);
  el.appendChild(content);
}

function collectPersonas(personaCards) {
  const personas = [];
  personaCards.forEach((card) => {
    const inputs = card.querySelectorAll('input[type="text"]');
    const name = (inputs[0]?.value ?? '').trim();
    const role = (inputs[1]?.value ?? '').trim();
    const concern = (inputs[2]?.value ?? '').trim();
    personas.push({ name, role, concern });
  });
  return personas;
}

function validateForm(productIdea, personas) {
  const namesFilled = personas.filter((p) => p.name.length > 0).length;
  const missingNameIndices = personas
    .map((p, idx) => (p.name ? null : idx))
    .filter((idx) => idx !== null);

  if (!productIdea.trim()) {
    return {
      message: 'Please describe your product idea.',
      missingNameIndices: [],
      productIdeaMissing: true,
    };
  }
  if (namesFilled < 3) {
    return {
      message:
        'Enter a name for at least three personas so the debate has enough perspectives.',
      missingNameIndices,
      productIdeaMissing: false,
    };
  }
  return { message: null, missingNameIndices: [], productIdeaMissing: false };
}

function setFormDisabled(form, disabled) {
  if (!form) return;
  form.classList.toggle('form-disabled', disabled);
  form.querySelectorAll('input, textarea, button, select').forEach((el) => {
    el.disabled = disabled;
  });
}

function clearFieldValidation(productIdeaEl, personaCards) {
  productIdeaEl.classList.remove('input-error');
  personaCards.forEach((card) => {
    card.classList.remove('persona-card-error');
    const nameInput = card.querySelector('input[type="text"]');
    if (nameInput) {
      nameInput.classList.remove('input-error');
    }
  });
}

function applyValidationStyles(productIdeaEl, personaCards, validationResult) {
  clearFieldValidation(productIdeaEl, personaCards);
  if (validationResult.productIdeaMissing) {
    productIdeaEl.classList.add('input-error');
  }
  validationResult.missingNameIndices.forEach((idx) => {
    const card = personaCards[idx];
    if (!card) return;
    card.classList.add('persona-card-error');
    const nameInput = card.querySelector('input[type="text"]');
    if (nameInput) {
      nameInput.classList.add('input-error');
    }
  });
}

function mapErrorMessage(statusCode, fallback) {
  if (statusCode === 401) return 'API key issue. Please check your setup.';
  if (statusCode === 429)
    return 'Too many requests. Please wait a minute and try again.';
  if (statusCode >= 500)
    return 'Something went wrong on the server. Please try again.';
  return fallback || 'Something went wrong. Please try again.';
}

function getSpeakerPaletteClass(speaker, speakerMap) {
  const key = (speaker || 'Unknown').trim() || 'Unknown';
  if (!speakerMap.has(key)) {
    speakerMap.set(key, SPEAKER_PALETTE[speakerMap.size % SPEAKER_PALETTE.length]);
  }
  return speakerMap.get(key);
}

function displayDebate(debate, container) {
  if (!container) return;
  container.innerHTML = '';

  if (!Array.isArray(debate) || debate.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'debate-empty';
    empty.textContent = 'No debate turns were returned.';
    container.appendChild(empty);
    return;
  }

  const speakerMap = new Map();
  const wrap = document.createElement('div');
  wrap.className = 'debate-thread';

  debate.forEach((turn, idx) => {
    const speaker = typeof turn?.speaker === 'string' ? turn.speaker : 'Persona';
    const message = typeof turn?.message === 'string' ? turn.message : '';

    const row = document.createElement('div');
    row.className = `debate-msg ${getSpeakerPaletteClass(speaker, speakerMap)} ${
      idx % 2 === 0 ? 'debate-msg--left' : 'debate-msg--right'
    }`;

    const head = document.createElement('div');
    head.className = 'debate-msg__head';

    const badge = document.createElement('span');
    badge.className = 'debate-msg__badge';
    badge.textContent = speaker;

    head.appendChild(badge);

    const body = document.createElement('div');
    body.className = 'debate-msg__body';
    body.textContent = message;

    row.appendChild(head);
    row.appendChild(body);
    wrap.appendChild(row);
  });

  container.appendChild(wrap);
}

function displaySynthesis(synthesis, container) {
  if (!container) return;
  container.innerHTML = '';

  const heading = document.createElement('h2');
  heading.className = 'synthesis-heading';
  heading.textContent = '💡 Key Tensions & Insights';

  const text = document.createElement('p');
  text.className = 'synthesis-text';
  text.textContent = typeof synthesis === 'string' ? synthesis : '';

  container.appendChild(heading);
  container.appendChild(text);
}

document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('simulation-form');
  const productIdeaEl = document.getElementById('product-idea');
  const personaCards = document.querySelectorAll('#personas-container .persona-card');
  const submitBtn = document.getElementById('run-simulation');
  const statusMessage = document.getElementById('status-message');
  const outputSection = document.getElementById('output-section');
  const debateContainer = document.getElementById('debate-container');
  const synthesisContainer = document.getElementById('synthesis-container');
  const inlineFormError = document.getElementById('inline-form-error');
  const historyList = document.getElementById('history-list');
  const clearHistoryBtn = document.getElementById('clear-history-btn');
  const retryButton = document.getElementById('retry-button');
  const storageEnabled = isLocalStorageAvailable();
  const refs = {
    historyList,
    outputSection,
    debateContainer,
    synthesisContainer,
  };

  // Expose for manual testing in console.
  window.clearHistory = () => clearHistoryStorage(storageEnabled);

  if (
    !form ||
    !productIdeaEl ||
    !submitBtn ||
    !statusMessage ||
    !outputSection ||
    !debateContainer ||
    !synthesisContainer ||
    !historyList ||
    !clearHistoryBtn ||
    !retryButton
  ) {
    console.error('app: missing required DOM nodes', {
      form: !!form,
      productIdeaEl: !!productIdeaEl,
      submitBtn: !!submitBtn,
      statusMessage: !!statusMessage,
      outputSection: !!outputSection,
      debateContainer: !!debateContainer,
      synthesisContainer: !!synthesisContainer,
      historyList: !!historyList,
      clearHistoryBtn: !!clearHistoryBtn,
      retryButton: !!retryButton,
    });
    return;
  }

  if (!storageEnabled) {
    setStatus(
      statusMessage,
      'Warning: localStorage is unavailable in this browser context. Simulation history will not persist.',
      'error',
    );
  } else {
    const existingHistory = getHistory(storageEnabled);
    renderHistory(existingHistory, refs);
  }

  clearHistoryBtn.addEventListener('click', () => {
    if (!window.confirm('Are you sure? This will delete all saved simulations.')) {
      return;
    }
    clearHistoryStorage(storageEnabled);
    renderHistory([], refs);
  });

  let progressTimer5 = null;
  let progressTimer15 = null;

  const resetProgressTimers = () => {
    if (progressTimer5) {
      window.clearTimeout(progressTimer5);
      progressTimer5 = null;
    }
    if (progressTimer15) {
      window.clearTimeout(progressTimer15);
      progressTimer15 = null;
    }
  };

  const beginLoadingProgress = () => {
    resetProgressTimers();
    setStatus(statusMessage, LOADING_TEXT_INITIAL, 'loading');
    progressTimer5 = window.setTimeout(() => {
      setStatus(statusMessage, LOADING_TEXT_5S, 'loading');
    }, 5000);
    progressTimer15 = window.setTimeout(() => {
      setStatus(statusMessage, LOADING_TEXT_15S, 'loading');
    }, 15000);
  };

  retryButton.addEventListener('click', () => {
    retryButton.classList.add('hidden');
    clearInlineFormError(inlineFormError);
    setStatus(statusMessage, '', null);
  });

  productIdeaEl.addEventListener('input', () => {
    productIdeaEl.classList.remove('input-error');
    clearInlineFormError(inlineFormError);
  });
  personaCards.forEach((card) => {
    const nameInput = card.querySelector('input[type="text"]');
    if (!nameInput) return;
    nameInput.addEventListener('input', () => {
      nameInput.classList.remove('input-error');
      card.classList.remove('persona-card-error');
      clearInlineFormError(inlineFormError);
    });
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearInlineFormError(inlineFormError);
    retryButton.classList.add('hidden');
    clearFieldValidation(productIdeaEl, personaCards);

    const productIdea = productIdeaEl.value;
    const personas = collectPersonas(personaCards);

    const validation = validateForm(productIdea, personas);
    if (validation.message) {
      applyValidationStyles(productIdeaEl, personaCards, validation);
      showInlineFormError(inlineFormError, validation.message);
      return;
    }

    setFormDisabled(form, true);
    submitBtn.textContent = BUTTON_LOADING;
    beginLoadingProgress();

    outputSection.classList.add('hidden');
    outputSection.setAttribute('aria-hidden', 'true');
    debateContainer.innerHTML = '';
    synthesisContainer.innerHTML = '';

    try {
      const res = await fetch('/api/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productIdea, personas }),
      });

      let payload = null;
      try {
        payload = await res.json();
      } catch (parseErr) {
        console.error('app: failed to parse response JSON', {
          status: res.status,
          cause: parseErr,
        });
        setStatus(
          statusMessage,
          'The server returned an unreadable response. Please try again.',
          'error',
        );
        return;
      }

      if (!res.ok) {
        const fallbackMsg =
          (payload && (payload.error || payload.details)) ||
          `Request failed (${res.status})`;
        const msg = mapErrorMessage(res.status, fallbackMsg);
        console.error('app: simulate request failed', {
          status: res.status,
          payload,
        });
        setStatus(statusMessage, typeof msg === 'string' ? msg : JSON.stringify(msg), 'error');
        retryButton.classList.remove('hidden');
        return;
      }

      const debate = payload.debate;
      const synthesis = payload.synthesis;

      displayDebate(debate, debateContainer);
      displaySynthesis(synthesis, synthesisContainer);

      const simulationRecord = buildSimulationRecord(
        productIdea,
        personas,
        debate,
        synthesis,
      );
      saveToHistory(simulationRecord, storageEnabled);
      renderHistory(getHistory(storageEnabled), refs);

      outputSection.classList.remove('hidden');
      outputSection.setAttribute('aria-hidden', 'false');
      outputSection.classList.add('output-visible');

      setStatus(statusMessage, 'Simulation complete.', 'success');
    } catch (err) {
      console.error('app: simulate threw', {
        message: err?.message,
        name: err?.name,
        stack: err?.stack,
      });
      const networkMessage = err instanceof TypeError
        ? 'Cannot connect to server. Check your internet connection.'
        : 'Something went wrong while contacting the server. Check your connection and try again.';
      setStatus(
        statusMessage,
        networkMessage,
        'error',
      );
      retryButton.classList.remove('hidden');
    } finally {
      resetProgressTimers();
      setFormDisabled(form, false);
      submitBtn.textContent = BUTTON_DEFAULT;
    }
  });
});
