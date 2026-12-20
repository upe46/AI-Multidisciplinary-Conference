let currentScenario = null;
let isInitialized = false;

const conferenceState = {
  sessionId: 0,
  turnToken: 0,
  mode: 'idle', // idle | fetching_user | fetching_auto | playing | countdown | waiting_user | intervening | paused | ended
  autoEnabled: true,
  consecutiveAutoBeats: 0,
  MAX_AUTO_BEATS: 3,
  pace: 'normal', // slow | normal | fast
  activeAbortController: null,
  cancelSleepFn: null
};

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
  document.querySelectorAll('.conf-btn').forEach(btn => {
    const radio = btn.querySelector('input[type="radio"]');
    if (radio && radio.checked) {
      btn.classList.add('selected');
    } else {
      btn.classList.remove('selected');
    }
  });

  document.querySelectorAll('.diff-btn').forEach(btn => {
    const radio = btn.querySelector('input[type="radio"]');
    if (radio && radio.checked) {
      btn.classList.add('selected');
    } else {
      btn.classList.remove('selected');
    }
  });
}

function setSendControlsLocked(locked) {
  const sendBtn = document.getElementById('send-btn');
  if (sendBtn) sendBtn.disabled = locked;
  document.querySelectorAll('.quick-cmd').forEach(btn => { btn.disabled = locked; });
}

function setInputEnabled(enabled) {
  const msgInput = document.getElementById('message-input');
  const sendBtn = document.getElementById('send-btn');
  if (msgInput) msgInput.disabled = !enabled;
  if (sendBtn) sendBtn.disabled = !enabled;
  document.querySelectorAll('.quick-cmd').forEach(btn => { btn.disabled = !enabled; });
}

function getUtteranceDelay(text, index) {
  const len = (text || '').length;
  if (conferenceState.pace === 'slow') {
    return (index === 0 ? 900 : 1800) + Math.min(len * 20, 2400);
  }
  if (conferenceState.pace === 'fast') {
    return (index === 0 ? 350 : 600) + Math.min(len * 6, 750);
  }
  return (index === 0 ? 550 : 1100) + Math.min(len * 13, 1600);
}

function getBetweenBeatDelay() {
  if (conferenceState.pace === 'slow') return 3200;
  if (conferenceState.pace === 'fast') return 1200;
  return 2200;
}

function cancellableSleep(ms, token, sessionId) {
  return new Promise(resolve => {
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      if (conferenceState.cancelSleepFn === cancel) {
        conferenceState.cancelSleepFn = null;
      }
      resolve(ok);
    };
    const timer = setTimeout(() => {
      const stillValid =
        conferenceState.sessionId === sessionId &&
        conferenceState.turnToken === token;
      finish(stillValid);
    }, ms);
    const cancel = () => {
      clearTimeout(timer);
      finish(false);
    };
    conferenceState.cancelSleepFn = cancel;
  });
}

function cancelActiveWork({ abortFetch = true } = {}) {
  conferenceState.turnToken += 1;
  if (typeof conferenceState.cancelSleepFn === 'function') {
    const cancelFn = conferenceState.cancelSleepFn;
    conferenceState.cancelSleepFn = null;
    cancelFn();
  }
  if (abortFetch && conferenceState.activeAbortController) {
    try {
      conferenceState.activeAbortController.abort();
    } catch (e) {
      // ignore
    }
    conferenceState.activeAbortController = null;
  }
  window.UI.toggleTypingIndicator(false);
}

function pauseConference(reason = 'manual') {
  const activeModes = ['playing', 'countdown', 'fetching_auto'];
  const isFetchingUser = conferenceState.mode === 'fetching_user';

  if (isFetchingUser) {
    // ユーザー自身が送信した直後の応答取得は中断しない
    return;
  }

  if (activeModes.includes(conferenceState.mode)) {
    const shouldAbortFetch = conferenceState.mode === 'fetching_auto';
    cancelActiveWork({ abortFetch: shouldAbortFetch });
  } else if (conferenceState.mode === 'idle') {
    return;
  }

  if (reason === 'hand_raise' || reason === 'typing' || reason === 'voice') {
    conferenceState.mode = 'intervening';
    const cueMap = {
      hand_raise: '✋ 議論を一時停止しました。質問や意見をそのまま入力して送信してください。',
      typing: '⌨ 入力を検知して議論を一時停止しました。送信するとチームが反応します。',
      voice: '🎙 音声入力を検知して議論を一時停止しました。話し終えたら送信してください。'
    };
    window.UI.updateConferenceStatus('intervening', cueMap[reason] || '議論を一時停止しました。');
    if (reason === 'hand_raise') {
      const msgInput = document.getElementById('message-input');
      if (msgInput) msgInput.focus();
    }
  } else {
    conferenceState.mode = 'paused';
    conferenceState.autoEnabled = false;
    window.UI.updateConferenceStatus('paused', '⏸ 議論を一時停止しています。「▶ 議論を再開」で続きからAI同士の討論を再開できます。');
  }

  setInputEnabled(true);
}

function resumeConference() {
  const resumable = ['paused', 'waiting_user', 'intervening', 'ended'];
  if (!resumable.includes(conferenceState.mode)) return;

  conferenceState.autoEnabled = true;
  conferenceState.consecutiveAutoBeats = 0;
  runConferenceBeat(window.API.AUTO_CONTINUE_PROMPT, { isAutoContinue: true });
}

function resetChatContainer() {
  const container = document.getElementById('chat-container');
  if (container) {
    container.innerHTML = `
      <div class="message system">
        <div class="message-content">カンファレンスが開始されました。AI専門職同士が自動で議論を進めます。いつでも「✋ 発言・介入」や入力欄から割り込んで質問・意見を伝えられます。</div>
      </div>
      <div class="message system">
        <div class="message-content system-note">※本システムは医療教育・臨床推論支援のためのシミュレーションです。最終的な診療判断は担当医療従事者が行います。</div>
      </div>
    `;
  }
}

async function runConferenceBeat(promptText, options = {}) {
  const { isInitial = false, isAutoContinue = false, isSummary = false } = options;

  // 前の再生や自動取得をクリーンに中断
  cancelActiveWork({ abortFetch: true });

  const mySession = conferenceState.sessionId;
  const myToken = conferenceState.turnToken;
  const controller = new AbortController();
  conferenceState.activeAbortController = controller;

  const isUserInitiated = !isInitial && !isAutoContinue;
  conferenceState.mode = isAutoContinue ? 'fetching_auto' : 'fetching_user';

  if (isUserInitiated) {
    setSendControlsLocked(true);
    window.UI.updateConferenceStatus('thinking', 'あなたの発言を受けて、専門職チームが検討・応答を準備しています...');
    window.UI.toggleTypingIndicator(true, '💬 専門職チームが検討中...');
  } else if (isInitial) {
    setInputEnabled(true);
    window.UI.updateConferenceStatus('thinking', 'カンファレンスを開始しています...');
    window.UI.toggleTypingIndicator(true, '💬 カンファレンスを開始しています...');
  } else {
    setInputEnabled(true);
    window.UI.updateConferenceStatus('running', '専門職同士で次の議論が続いています... いつでも入力や「✋ 発言・介入」で割り込めます');
    window.UI.toggleTypingIndicator(true, '💬 専門職同士で議論が続いています...');
  }

  try {
    const result = await window.API.requestTurn(promptText, {
      isInitial,
      signal: controller.signal
    });

    if (conferenceState.activeAbortController === controller) {
      conferenceState.activeAbortController = null;
    }

    if (mySession !== conferenceState.sessionId || myToken !== conferenceState.turnToken) {
      return;
    }

    window.UI.updateStatusBar(result.model);
    if (isUserInitiated) {
      setSendControlsLocked(false);
    }

    const parsed = window.UI.parseAiResponse(result.rawText);
    const messages = parsed.messages || [];

    if (messages.length === 0) {
      window.UI.toggleTypingIndicator(false);
      conferenceState.mode = 'waiting_user';
      window.UI.updateConferenceStatus('waiting', '💬 発言を取得できませんでした。「▶ 議論を再開」またはメッセージ送信をお試しください。');
      return;
    }

    conferenceState.mode = 'playing';

    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      const meta = window.UI.getRoleMeta(msg.sender);

      window.UI.toggleTypingIndicator(true, `${meta.icon} ${msg.sender} が発言中...`, msg.sender);
      window.UI.updateConferenceStatus(
        'running',
        `${msg.sender} が発言中... いつでも入力や「✋ 発言・介入」で割り込めます`
      );

      const delay = getUtteranceDelay(msg.text, i);
      const completed = await cancellableSleep(delay, myToken, mySession);
      if (!completed) {
        // 途中で割り込み・一時停止されたため、未表示の発言は履歴に記録しない
        return;
      }

      if (i === 0) {
        if (isInitial) {
          window.API.resetHistory();
        }
        window.API.commitTurnStart(promptText);
      }

      window.UI.toggleTypingIndicator(false);
      window.UI.addMessage(msg.sender, msg.text, false, false);
      window.API.appendModelUtterance(msg.sender, msg.text);
      window.UI.ensureTargetRoleOption(msg.sender);

      if (Array.isArray(msg.updateInfos)) {
        msg.updateInfos.forEach(info => window.UI.addSidebarInfo(info));
      }
    }

    window.UI.toggleTypingIndicator(false);

    if (mySession !== conferenceState.sessionId || myToken !== conferenceState.turnToken) {
      return;
    }

    if (isSummary) {
      conferenceState.mode = 'ended';
      conferenceState.consecutiveAutoBeats = 0;
      window.UI.updateConferenceStatus(
        'ended',
        '📝 議論のまとめが完了しました。追加の質問や「▶ 議論を再開」で続けることもできます。'
      );
      return;
    }

    if (parsed.pauseForUser || !conferenceState.autoEnabled) {
      conferenceState.mode = 'waiting_user';
      conferenceState.consecutiveAutoBeats = 0;
      window.UI.updateConferenceStatus(
        'waiting',
        '💬 あなたへの問いかけ・議論の区切りです。意見や質問を入力するか、「▶ 議論を再開」でAI同士の議論を続けられます。'
      );
      return;
    }

    if (conferenceState.consecutiveAutoBeats < conferenceState.MAX_AUTO_BEATS) {
      conferenceState.mode = 'countdown';
      window.UI.updateConferenceStatus(
        'running',
        '🟢 AI同士の議論が進行中... 割り込むなら今がチャンスです（入力または「✋ 発言・介入」）'
      );
      const waitOk = await cancellableSleep(getBetweenBeatDelay(), myToken, mySession);
      if (!waitOk) return;

      conferenceState.consecutiveAutoBeats += 1;
      const nextPrompt =
        conferenceState.consecutiveAutoBeats >= conferenceState.MAX_AUTO_BEATS
          ? window.API.AUTO_CONTINUE_CHECKIN_PROMPT
          : window.API.AUTO_CONTINUE_PROMPT;

      runConferenceBeat(nextPrompt, { isAutoContinue: true });
    } else {
      conferenceState.mode = 'waiting_user';
      conferenceState.consecutiveAutoBeats = 0;
      window.UI.updateConferenceStatus(
        'waiting',
        '💬 一区切りつきました。あなたの意見や質問を入力するか、「▶ 議論を再開」で続きを聴けます。'
      );
    }
  } catch (error) {
    if (conferenceState.activeAbortController === controller) {
      conferenceState.activeAbortController = null;
    }
    if (error.isUserAbort || mySession !== conferenceState.sessionId || myToken !== conferenceState.turnToken) {
      return;
    }
    console.error("Conference beat error:", error);
    window.UI.toggleTypingIndicator(false);
    setInputEnabled(true);
    conferenceState.mode = 'paused';
    window.UI.updateConferenceStatus('paused', '⚠️ 通信エラーにより一時停止しました。再試行または再開してください。');

    const errorTitle = isInitial
      ? "カンファレンスの開始に失敗しました: "
      : "応答の取得に失敗しました: ";
    window.UI.addErrorMessage(errorTitle + error.message, () => {
      runConferenceBeat(promptText, { isInitial, isAutoContinue, isSummary });
    });
  }
}

function startConference() {
  conferenceState.autoEnabled = true;
  conferenceState.consecutiveAutoBeats = 0;
  runConferenceBeat("カンファレンスを開始してください。", { isInitial: true });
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

  // 既存セッションを完全終了してリセット
  conferenceState.sessionId += 1;
  cancelActiveWork({ abortFetch: true });

  // Reset chat and setup UI
  resetChatContainer();
  window.UI.setBadges(currentScenario.title, role, difficultyName);
  window.UI.populatePatientInfo(currentScenario);
  window.UI.populateTargetSelect(currentScenario);
  window.UI.updateModelBadge(null);
  window.UI.setupModal();
  window.UI.showScreen('conference-screen');
  setInputEnabled(true);
  
  // Initialize AI
  window.API.setSystemPrompt(currentScenario, role, difficulty);
  
  // Start conference
  startConference();
}

async function handleSendMessage(commandText = null) {
  const inputEl = document.getElementById('message-input');
  const targetEl = document.getElementById('target-select');
  const isCommand = typeof commandText === 'string' && commandText.length > 0;
  const text = isCommand ? commandText : (inputEl ? inputEl.value.trim() : '');
  
  if (!text) return;

  // 送信中は二重送信を防止（自律議論中・再生中・カウントダウン中の割り込み送信は許可）
  if (conferenceState.mode === 'fetching_user') return;

  const target = targetEl ? targetEl.value : '全体';
  const apiMessage = (isCommand || target === '全体') ? text : `【${target}へ】${text}`;
  const isSummary = isCommand && text === 'まとめて';

  // ユーザー発言を表示
  window.UI.addMessage('あなた', text, true);
  if (inputEl && !isCommand) {
    inputEl.value = '';
    inputEl.style.height = '40px';
  }

  // 割り込み時は自動進行を継続できる状態にリセットして次のビートを実行
  conferenceState.autoEnabled = !isSummary;
  conferenceState.consecutiveAutoBeats = 0;

  runConferenceBeat(apiMessage, { isInitial: false, isAutoContinue: false, isSummary });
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
        conferenceState.sessionId += 1;
        cancelActiveWork({ abortFetch: true });
        conferenceState.mode = 'idle';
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

  // Intervention & auto-discussion controls
  const interveneBtn = document.getElementById('btn-intervene');
  if (interveneBtn) {
    interveneBtn.addEventListener('click', () => {
      pauseConference('hand_raise');
    });
  }

  const toggleAutoBtn = document.getElementById('btn-toggle-auto');
  if (toggleAutoBtn) {
    toggleAutoBtn.addEventListener('click', () => {
      const activeModes = ['playing', 'countdown', 'fetching_auto', 'fetching_user'];
      if (activeModes.includes(conferenceState.mode)) {
        pauseConference('manual');
      } else {
        resumeConference();
      }
    });
  }

  document.querySelectorAll('.pace-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const newPace = btn.getAttribute('data-pace');
      if (!newPace) return;
      conferenceState.pace = newPace;
      document.querySelectorAll('.pace-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });
  
  // Send button & input handlers
  const sendBtn = document.getElementById('send-btn');
  if (sendBtn) {
    sendBtn.addEventListener('click', () => handleSendMessage());
  }

  // Quick conference commands（反対意見／専門家追加／まとめて）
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
    inputEl.addEventListener('input', () => {
      autoResize(inputEl);
      if (
        inputEl.value.trim().length > 0 &&
        ['playing', 'countdown', 'fetching_auto'].includes(conferenceState.mode)
      ) {
        pauseConference('typing');
      }
    });
  }

  // Setup Speech input（音声入力開始時に自動で議論を一時停止）
  const micBtn = document.getElementById('mic-btn');
  if (micBtn && inputEl && window.SpeechInput) {
    new window.SpeechInput(inputEl, micBtn, () => pauseConference('voice'));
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
