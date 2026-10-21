let currentScenario = null;
let isSending = false;
let isInitialized = false;

function getSelectedConferenceId() {
  const checked = document.querySelector('input[name="conference"]:checked');
  return checked ? checked.value : 'nst';
}

function getSelectedRole() {
  const select = document.getElementById('role-select');
  return select ? select.value : '医学生';
}

function getSelectedDifficulty() {
  const checked = document.querySelector('input[name="difficulty"]:checked');
  return checked ? checked.value : 'beginner';
}

function syncRadioCardsUI() {
  // Update conference button styles
  document.querySelectorAll('.conf-btn').forEach(btn => {
    const radio = btn.querySelector('input[type="radio"]');
    if (radio && radio.checked) {
      btn.classList.add('selected');
    } else {
      btn.classList.remove('selected');
    }
  });

  // Update difficulty button styles
  document.querySelectorAll('.diff-btn').forEach(btn => {
    const radio = btn.querySelector('input[type="radio"]');
    if (radio && radio.checked) {
      btn.classList.add('selected');
    } else {
      btn.classList.remove('selected');
    }
  });
}

function setInputEnabled(enabled) {
  const msgInput = document.getElementById('message-input');
  const sendBtn = document.getElementById('send-btn');
  if (msgInput) msgInput.disabled = !enabled;
  if (sendBtn) sendBtn.disabled = !enabled;
  document.querySelectorAll('.quick-cmd').forEach(btn => { btn.disabled = !enabled; });
  isSending = !enabled;
}

function resetChatContainer() {
  const container = document.getElementById('chat-container');
  if (container) {
    container.innerHTML = `
      <div class="message system">
        <div class="message-content">カンファレンスが開始されました。</div>
      </div>
      <div class="message system">
        <div class="message-content system-note">※本システムは医療教育・臨床推論支援のためのシミュレーションです。最終的な診療判断は担当医療従事者が行います。</div>
      </div>
    `;
  }
}

async function startConference() {
  window.UI.toggleTypingIndicator(true);
  setInputEnabled(false);
  try {
    const responseText = await window.API.sendMessage(null, true);
    window.UI.toggleTypingIndicator(false);
    await window.UI.parseAiResponseAndAddMessages(responseText);
    window.UI.updateStatusBar(window.API.activeModel);
    setInputEnabled(true);
    const msgInput = document.getElementById('message-input');
    if (msgInput) msgInput.focus();
  } catch (error) {
    console.error("Conference start error:", error);
    window.UI.toggleTypingIndicator(false);
    window.UI.addErrorMessage("カンファレンスの開始に失敗しました: " + error.message, () => startConference());
    setInputEnabled(true);
  }
}

async function handleSetupSubmit(e) {
  if (e) {
    e.preventDefault();
    e.stopPropagation();
  }
  
  const confId = getSelectedConferenceId();
  const role = getSelectedRole();
  const difficulty = getSelectedDifficulty();

  // APIキー入力欄の値があれば自動保存
  const apiKeyInput = document.getElementById('api-key-input');
  if (apiKeyInput && apiKeyInput.value.trim()) {
    localStorage.setItem('gemini_api_key', apiKeyInput.value.trim());
  } else if (window.API && window.API.DEFAULT_API_KEY) {
    localStorage.setItem('gemini_api_key', window.API.DEFAULT_API_KEY);
  }

  currentScenario = (window.SCENARIOS && window.SCENARIOS[confId]) ? window.SCENARIOS[confId] : (window.SCENARIOS ? window.SCENARIOS.nst : null);
  if (!currentScenario) {
    alert("シナリオデータの取得に失敗しました。ページを再読み込みしてください。");
    return;
  }

  const difficultyObj = currentScenario.difficulty_levels ? currentScenario.difficulty_levels[difficulty] : null;
  const difficultyName = difficultyObj ? difficultyObj.name : "初級";

  // Reset chat and setup UI
  resetChatContainer();
  window.UI.setBadges(currentScenario.title, role, difficultyName);
  window.UI.populatePatientInfo(currentScenario);
  window.UI.populateTargetSelect(currentScenario);
  window.UI.setupModal();
  window.UI.showScreen('conference-screen');
  
  // Initialize AI
  window.API.setSystemPrompt(currentScenario, role, difficulty);
  
  // Start conference
  startConference();
}

async function handleSendMessage(commandText = null) {
  if (isSending) return;

  const inputEl = document.getElementById('message-input');
  const targetEl = document.getElementById('target-select');
  const isCommand = typeof commandText === 'string' && commandText.length > 0;
  const text = isCommand ? commandText : (inputEl ? inputEl.value.trim() : '');
  
  if (!text) return;

  const target = targetEl ? targetEl.value : '全体';
  // クイックコマンド（続けて・まとめて等）は宛先を付けずにそのまま送信
  const apiMessage = (isCommand || target === '全体') ? text : `【${target}へ】${text}`;

  // Add user message to UI
  window.UI.addMessage('あなた', text, true);
  if (inputEl && !isCommand) {
    inputEl.value = '';
    inputEl.style.height = '40px';
  }
  
  // Send to API
  setInputEnabled(false);
  window.UI.toggleTypingIndicator(true);
  try {
    const responseText = await window.API.sendMessage(apiMessage);
    window.UI.toggleTypingIndicator(false);
    await window.UI.parseAiResponseAndAddMessages(responseText);
    setInputEnabled(true);
    if (inputEl) inputEl.focus();
  } catch (error) {
    console.error("Send message error:", error);
    window.UI.toggleTypingIndicator(false);
    window.UI.addErrorMessage("送信に失敗しました: " + error.message, () => {
      window.UI.toggleTypingIndicator(true);
      setInputEnabled(false);
      window.API.sendMessage(apiMessage).then(async resp => {
        window.UI.toggleTypingIndicator(false);
        await window.UI.parseAiResponseAndAddMessages(resp);
        setInputEnabled(true);
        if (inputEl) inputEl.focus();
      }).catch(err => {
        window.UI.toggleTypingIndicator(false);
        window.UI.addErrorMessage("再試行にも失敗しました: " + err.message);
        setInputEnabled(true);
      });
    });
    setInputEnabled(true);
  }
}

// Textarea auto-resize
function autoResize(el) {
  if (!el) return;
  el.style.height = '40px';
  el.style.height = Math.min(el.scrollHeight, 120) + 'px';
}

function setupApiKeyControls() {
  const apiKeyInput = document.getElementById('api-key-input');
  const saveKeyBtn = document.getElementById('save-key-btn');
  const toggleKeyBtn = document.getElementById('toggle-key-visibility-btn');

  if (apiKeyInput) {
    let savedKey = localStorage.getItem('gemini_api_key');
    
    // 古いデフォルトキーが保存されていた場合は最新の共通キーに更新
    if (savedKey && window.API && window.API.OLD_DEFAULT_KEYS && window.API.OLD_DEFAULT_KEYS.includes(savedKey.trim())) {
      savedKey = window.API.DEFAULT_API_KEY;
      localStorage.setItem('gemini_api_key', savedKey);
    }
    
    // 保存されたキーがない場合はデフォルトキーを自動セット
    if (!savedKey && window.API && window.API.DEFAULT_API_KEY) {
      savedKey = window.API.DEFAULT_API_KEY;
      localStorage.setItem('gemini_api_key', savedKey);
    }

    if (savedKey) {
      apiKeyInput.value = savedKey;
      if (saveKeyBtn) {
        saveKeyBtn.textContent = '設定済 ✓';
        saveKeyBtn.classList.add('saved');
      }
    }

    apiKeyInput.addEventListener('input', () => {
      if (saveKeyBtn) {
        saveKeyBtn.textContent = '保存';
        saveKeyBtn.classList.remove('saved');
      }
    });
  }

  if (saveKeyBtn && apiKeyInput) {
    saveKeyBtn.addEventListener('click', () => {
      const key = apiKeyInput.value.trim();
      if (key) {
        localStorage.setItem('gemini_api_key', key);
        saveKeyBtn.textContent = '保存済 ✓';
        saveKeyBtn.classList.add('saved');
      } else {
        localStorage.removeItem('gemini_api_key');
        if (window.API && window.API.DEFAULT_API_KEY) {
          apiKeyInput.value = window.API.DEFAULT_API_KEY;
          localStorage.setItem('gemini_api_key', window.API.DEFAULT_API_KEY);
          saveKeyBtn.textContent = '共通キー適用 ✓';
          saveKeyBtn.classList.add('saved');
        } else {
          saveKeyBtn.textContent = '削除済';
          saveKeyBtn.classList.remove('saved');
        }
      }
    });
  }

  if (toggleKeyBtn && apiKeyInput) {
    toggleKeyBtn.addEventListener('click', () => {
      if (apiKeyInput.type === 'password') {
        apiKeyInput.type = 'text';
        toggleKeyBtn.textContent = '非表示';
      } else {
        apiKeyInput.type = 'password';
        toggleKeyBtn.textContent = '表示切替';
      }
    });
  }
}

function init() {
  if (isInitialized) return;
  isInitialized = true;

  // Radio button change listeners for Conference and Difficulty
  document.querySelectorAll('input[name="conference"]').forEach(radio => {
    radio.addEventListener('change', syncRadioCardsUI);
  });

  document.querySelectorAll('input[name="difficulty"]').forEach(radio => {
    radio.addEventListener('change', syncRadioCardsUI);
  });

  // API Key controls
  setupApiKeyControls();

  // Back button listener
  const backBtn = document.getElementById('back-to-setup-btn');
  if (backBtn) {
    backBtn.addEventListener('click', () => {
      if (confirm('カンファレンス選択画面に戻りますか？現在の進行内容はリセットされます。')) {
        window.UI.showScreen('setup-screen');
      }
    });
  }

  // Setup form & start button click
  const startBtn = document.getElementById('start-conference-btn');
  if (startBtn) {
    startBtn.addEventListener('click', handleSetupSubmit);
  }

  const setupForm = document.getElementById('setup-form');
  if (setupForm) {
    setupForm.addEventListener('submit', handleSetupSubmit);
  }
  
  // Send button & input handlers
  const sendBtn = document.getElementById('send-btn');
  if (sendBtn) {
    sendBtn.addEventListener('click', () => handleSendMessage());
  }

  // Quick conference commands（続けて／反対意見／専門家追加／まとめて）
  document.querySelectorAll('.quick-cmd').forEach(btn => {
    btn.addEventListener('click', () => {
      const command = btn.getAttribute('data-command');
      if (command) handleSendMessage(command);
    });
  });
  
  const inputEl = document.getElementById('message-input');
  if (inputEl) {
    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        handleSendMessage();
      }
    });
    inputEl.addEventListener('input', () => autoResize(inputEl));
  }

  // Setup Speech input
  const micBtn = document.getElementById('mic-btn');
  if (micBtn && inputEl && window.SpeechInput) {
    new window.SpeechInput(inputEl, micBtn);
  }

  // Initial sync of button UI
  syncRadioCardsUI();
}

// Start app
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
