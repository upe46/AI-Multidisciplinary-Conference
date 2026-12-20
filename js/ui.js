window.UI = {
  addedSidebarInfos: new Set(),

  showScreen(screenId) {
    document.querySelectorAll('.screen').forEach(screen => {
      screen.classList.remove('active');
    });
    const target = document.getElementById(screenId);
    if (target) {
      target.classList.add('active');
    }
  },

  setBadges(conferenceTitle, role, difficultyName) {
    const titleEl = document.getElementById('conference-header-title');
    if (titleEl) {
      titleEl.textContent = conferenceTitle;
    }
    const roleBadge = document.getElementById('current-role-badge');
    if (roleBadge) {
      roleBadge.textContent = role;
    }
    const diffBadge = document.getElementById('current-difficulty-badge');
    if (diffBadge) {
      diffBadge.textContent = difficultyName;
    }
  },

  // キャラクターのメタデータ定義（職種ごとのアイコン・スタイル・表示名）
  ROLE_MAP: {
    '医師': { roleClass: 'doctor', icon: '🩺', displayName: '医師' },
    '管理栄養士': { roleClass: 'dietitian', icon: '🥗', displayName: '管理栄養士' },
    '栄養士': { roleClass: 'dietitian', icon: '🥗', displayName: '管理栄養士' },
    '看護師': { roleClass: 'nurse', icon: '🌸', displayName: '看護師' },
    '師長': { roleClass: 'nurse', icon: '🌸', displayName: '病棟師長' },
    'WOC': { roleClass: 'woc', icon: '🌸', displayName: 'WOC認定看護師' },
    'ST': { roleClass: 'st', icon: '🗣️', displayName: 'ST（言語聴覚士）' },
    '言語聴覚士': { roleClass: 'st', icon: '🗣️', displayName: 'ST（言語聴覚士）' },
    'PT': { roleClass: 'pt', icon: '🏃', displayName: 'PT（理学療法士）' },
    '理学療法士': { roleClass: 'pt', icon: '🏃', displayName: 'PT（理学療法士）' },
    'OT': { roleClass: 'ot', icon: '🎨', displayName: 'OT（作業療法士）' },
    '作業療法士': { roleClass: 'ot', icon: '🎨', displayName: 'OT（作業療法士）' },
    '薬剤師': { roleClass: 'pharmacist', icon: '💊', displayName: '薬剤師' },
    '臨床検査技師': { roleClass: 'technician', icon: '🔬', displayName: '検査技師' },
    '検査技師': { roleClass: 'technician', icon: '🔬', displayName: '検査技師' },
    '技師': { roleClass: 'technician', icon: '🔬', displayName: '検査技師' },
    '医療ソーシャルワーカー': { roleClass: 'msw', icon: '🤝', displayName: 'MSW' },
    'MSW': { roleClass: 'msw', icon: '🤝', displayName: 'MSW' },
    'ソーシャルワーカー': { roleClass: 'msw', icon: '🤝', displayName: 'MSW' },
    'ケアマネ': { roleClass: 'msw', icon: '📋', displayName: 'ケアマネジャー' },
    '医療安全': { roleClass: 'safety', icon: '🛡️', displayName: '医療安全管理者' },
    '安全管理': { roleClass: 'safety', icon: '🛡️', displayName: '医療安全管理者' },
    '心理': { roleClass: 'msw', icon: '💭', displayName: '公認心理師' }
  },

  getRoleMeta(sender) {
    if (!sender) return { roleClass: '', icon: '💬', displayName: sender };
    for (const [key, meta] of Object.entries(this.ROLE_MAP)) {
      if (sender.includes(key)) {
        return {
          roleClass: meta.roleClass,
          icon: meta.icon,
          displayName: sender // 送信者名そのものを活かす（例: 医師 佐藤）
        };
      }
    }
    return { roleClass: 'ai', icon: '💬', displayName: sender };
  },

  renderConferenceCards(conferenceList, onSelect) {
    const grid = document.getElementById('conference-grid');
    if (!grid) return;

    grid.innerHTML = '';
    conferenceList.forEach(conf => {
      const card = document.createElement('div');
      card.className = 'conference-card';
      card.setAttribute('data-id', conf.id);

      card.innerHTML = `
        <div class="card-top">
          <span class="card-icon">${conf.icon || '🏥'}</span>
          <span class="card-tag">${conf.tag || '多職種'}</span>
        </div>
        <div class="card-title">${conf.title}</div>
        <p class="card-desc">${conf.description}</p>
        <div class="card-roles">参加: ${conf.keyRoles}</div>
      `;

      card.addEventListener('click', () => {
        document.querySelectorAll('.conference-card').forEach(c => c.classList.remove('selected'));
        card.classList.add('selected');
        onSelect(conf.id);
      });

      grid.appendChild(card);
    });
  },

  populateTargetSelect(scenario) {
    const targetSelect = document.getElementById('target-select');
    if (!targetSelect) return;

    targetSelect.innerHTML = '<option value="全体">👥 全員</option>';
    if (scenario && scenario.ai_roles) {
      scenario.ai_roles.forEach(ai => {
        const option = document.createElement('option');
        option.value = ai.role;
        option.textContent = `${ai.icon || '💬'} ${ai.title || ai.name || ai.role}`;
        targetSelect.appendChild(option);
      });
    }
  },

  ensureTargetRoleOption(sender) {
    if (!sender || sender === 'AI') return;
    const targetSelect = document.getElementById('target-select');
    if (!targetSelect) return;

    const existingValues = Array.from(targetSelect.options).map(o => o.value);
    const alreadyExists = existingValues.some(val => {
      if (val === '全体') return false;
      return val === sender || sender.includes(val) || val.includes(sender);
    });
    if (alreadyExists) return;

    const meta = this.getRoleMeta(sender);
    const option = document.createElement('option');
    option.value = sender;
    option.textContent = `${meta.icon} ${sender}`;
    targetSelect.appendChild(option);
  },

  highlightSpeaker(sender) {
    const cards = document.querySelectorAll('.character-card');
    cards.forEach(card => card.classList.remove('speaking'));
    if (!sender) return;

    const senderClass = this.getRoleMeta(sender).roleClass;
    let matchedCard = null;

    for (const card of cards) {
      const roleAttr = card.getAttribute('data-role') || '';
      const nameAttr = card.getAttribute('data-name') || '';
      const surname = nameAttr ? nameAttr.split(/\s+/)[0] : '';
      if (
        (roleAttr && (sender === roleAttr || sender.includes(roleAttr) || roleAttr.includes(sender))) ||
        (surname && sender.includes(surname))
      ) {
        matchedCard = card;
        break;
      }
    }

    if (!matchedCard && senderClass && senderClass !== 'ai') {
      for (const card of cards) {
        const roleAttr = card.getAttribute('data-role') || '';
        if (this.getRoleMeta(roleAttr).roleClass === senderClass) {
          matchedCard = card;
          break;
        }
      }
    }

    if (matchedCard) {
      matchedCard.classList.add('speaking');
    }
  },

  addMessage(sender, text, isUser = false, isSystem = false) {
    const container = document.getElementById('chat-container');
    const msgDiv = document.createElement('div');
    
    let roleClass = '';
    let icon = '';
    let displaySender = sender;

    if (!isSystem && !isUser && sender) {
      const meta = this.getRoleMeta(sender);
      roleClass = meta.roleClass;
      icon = meta.icon;
      displaySender = `${icon} ${displaySender}`;
    } else if (isUser) {
      displaySender = `👤 あなた`;
    }

    msgDiv.className = `message ${isSystem ? 'system' : (isUser ? 'user' : 'ai')} ${roleClass}`;
    
    if (!isSystem && displaySender) {
      const senderDiv = document.createElement('div');
      senderDiv.className = 'message-sender';
      senderDiv.textContent = displaySender;
      msgDiv.appendChild(senderDiv);
    }

    const contentDiv = document.createElement('div');
    contentDiv.className = 'message-content';
    contentDiv.textContent = text;
    msgDiv.appendChild(contentDiv);

    container.appendChild(msgDiv);
    container.scrollTop = container.scrollHeight;
  },

  addErrorMessage(text, retryCallback) {
    const container = document.getElementById('chat-container');
    const msgDiv = document.createElement('div');
    msgDiv.className = 'message system error-message';

    const contentDiv = document.createElement('div');
    contentDiv.className = 'message-content';
    
    // エラーテキスト
    const textSpan = document.createElement('span');
    textSpan.textContent = text;
    contentDiv.appendChild(textSpan);

    const btnWrapper = document.createElement('div');
    btnWrapper.style.marginTop = '0.6rem';
    btnWrapper.style.display = 'flex';
    btnWrapper.style.gap = '0.5rem';
    btnWrapper.style.justifyContent = 'center';

    if (retryCallback) {
      const retryBtn = document.createElement('button');
      retryBtn.className = 'retry-btn';
      retryBtn.textContent = '🔄 再試行';
      retryBtn.addEventListener('click', () => {
        msgDiv.remove();
        retryCallback();
      });
      btnWrapper.appendChild(retryBtn);
    }

    const backBtn = document.createElement('button');
    backBtn.className = 'retry-btn';
    backBtn.style.background = '#64748B';
    backBtn.textContent = '⚙️ 設定・APIキー入力へ戻る';
    backBtn.addEventListener('click', () => {
      this.showScreen('setup-screen');
    });
    btnWrapper.appendChild(backBtn);

    contentDiv.appendChild(btnWrapper);
    msgDiv.appendChild(contentDiv);
    container.appendChild(msgDiv);
    container.scrollTop = container.scrollHeight;
  },

  parseAiResponse(aiResponseText) {
    const rawText = String(aiResponseText || '');
    const pauseForUser = /【PAUSE_FOR_USER】/.test(rawText);
    const cleanedText = rawText.replace(/【PAUSE_FOR_USER】/g, '');
    const lines = cleanedText.split('\n');
    const messageList = [];
    let currentSender = "AI";
    let currentMessage = [];
    let currentUpdateInfos = [];
    
    const flushMessage = () => {
      if (currentMessage.length > 0 || currentUpdateInfos.length > 0) {
        if (currentMessage.length > 0) {
          messageList.push({
            sender: currentSender,
            text: currentMessage.join('\n'),
            updateInfos: currentUpdateInfos
          });
        }
        currentMessage = [];
        currentUpdateInfos = [];
      }
    };

    for (let line of lines) {
      // コマンドのパース（副作用はこの段階では実行せず、各発言に紐づける）
      const updateRegex = /【UPDATE_INFO:\s*(.*?)】/g;
      let updateMatch;
      while ((updateMatch = updateRegex.exec(line)) !== null) {
        const info = (updateMatch[1] || '').trim();
        if (info) currentUpdateInfos.push(info);
      }
      line = line.replace(/【UPDATE_INFO:\s*.*?】/g, '').trim();

      // Match "[看護師]: ...", "管理栄養士: ...", "**ST**: ...", "**司会AI：**" etc.
      const match = line.match(/^\s*(\*{0,2})\[?([^\:：\]\*\[]+?)\]?\*{0,2}\s*[:：]\s*\*{0,2}\s*(.*)$/);
      if (match) {
        const potentialSender = match[2].trim();
        const isBracketed = /^\s*\*{0,2}\[/.test(line);
        const isBold = match[1] === '**';
        const isKnownRole = this.getRoleMeta(potentialSender).roleClass !== 'ai';
        // 箇条書き・見出し（まとめ出力など）は発言者として扱わない
        const looksLikeListItem = /^[-・#•\d０-９]/.test(potentialSender);
        if (potentialSender.length > 0 && potentialSender.length < 25 && !looksLikeListItem && (isBracketed || isBold || isKnownRole)) {
          flushMessage();
          currentSender = potentialSender;
          let content = (match[3] || '').trim();
          // 発言全体を囲む「」を除去
          if (/^「[^「」]*」$/.test(content)) {
            content = content.slice(1, -1).trim();
          }
          if (content) {
            currentMessage.push(content);
          }
          continue;
        }
      }
      
      if (line.trim() !== '' && line.trim() !== '**') {
        let content = line.trim();
        if (/^「[^「」]*」$/.test(content)) {
          content = content.slice(1, -1).trim();
        }
        currentMessage.push(content);
      }
    }
    flushMessage();

    return { messages: messageList, pauseForUser };
  },

  async parseAiResponseAndAddMessages(aiResponseText) {
    const { messages } = this.parseAiResponse(aiResponseText);

    // 後方互換: 一括再生する場合
    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      const meta = this.getRoleMeta(msg.sender);
      this.toggleTypingIndicator(true, `${meta.icon} ${msg.sender} が発言中...`, msg.sender);
      const delay = i === 0 ? 300 : 650;
      await new Promise(resolve => setTimeout(resolve, delay));
      this.toggleTypingIndicator(false);
      this.addMessage(msg.sender, msg.text, false, false);
      this.ensureTargetRoleOption(msg.sender);
      (msg.updateInfos || []).forEach(info => this.addSidebarInfo(info));
    }
  },

  toggleTypingIndicator(show, speakerLabel = null, highlightRole = null) {
    const indicator = document.getElementById('typing-indicator');
    const speakerEl = document.getElementById('typing-speaker');
    const container = document.getElementById('chat-container');
    
    if (speakerEl) {
      speakerEl.textContent = (show && speakerLabel) ? speakerLabel : '';
    }

    if (indicator) {
      if (show) {
        indicator.classList.remove('hidden');
      } else {
        indicator.classList.add('hidden');
      }
    }

    this.highlightSpeaker(show ? (highlightRole || null) : null);

    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  },

  updateConferenceStatus(state, cueText = '') {
    const pill = document.getElementById('conference-live-status');
    const textEl = document.getElementById('live-status-text');
    const cueEl = document.getElementById('conference-cue-text');
    const interveneBtn = document.getElementById('btn-intervene');
    const toggleBtn = document.getElementById('btn-toggle-auto');

    const labels = {
      running: '議論進行中',
      thinking: '発言準備中',
      waiting: 'あなたの発言チャンス',
      intervening: '介入待機中',
      paused: '一時停止中',
      ended: 'まとめ完了'
    };

    if (pill) {
      pill.className = `live-status-pill ${state || 'paused'}`;
    }
    if (textEl) {
      textEl.textContent = labels[state] || '準備中';
    }
    if (cueEl && typeof cueText === 'string') {
      cueEl.textContent = cueText;
    }

    const isActive = state === 'running' || state === 'thinking';
    if (interveneBtn) {
      interveneBtn.classList.toggle('active-pulse', isActive);
    }
    if (toggleBtn) {
      if (isActive) {
        toggleBtn.textContent = '⏸ 一時停止';
        toggleBtn.classList.remove('resume');
        toggleBtn.title = 'AI同士の自律議論を一時停止';
      } else {
        toggleBtn.textContent = '▶ 議論を再開';
        toggleBtn.classList.add('resume');
        toggleBtn.title = 'AI同士の自律議論を再開';
      }
    }
  },

  updateModelBadge(modelName) {
    const badge = document.getElementById('active-model-badge');
    if (!badge) return;
    if (!modelName) {
      badge.classList.add('hidden');
      badge.textContent = '';
      return;
    }
    const displayName = (window.API && window.API.getModelDisplayName)
      ? window.API.getModelDisplayName(modelName)
      : modelName;
    badge.textContent = `⚡ ${displayName}`;
    badge.title = `使用モデル: ${modelName}`;
    badge.classList.remove('hidden');
  },

  updateStatusBar(modelName) {
    this.updateModelBadge(modelName);
    const bar = document.getElementById('status-bar');
    if (bar) {
      bar.style.display = 'none';
    }
  },

  populatePatientInfo(scenario) {
    const container = document.getElementById('patient-info-content');
    if (!container) return;

    this.addedSidebarInfos = new Set();

    const p = scenario.patient || {};
    const aiRoles = scenario.ai_roles || [];
    
    const rolesHtml = aiRoles.map(r => `
      <div class="character-card" data-role="${r.role || ''}" data-name="${r.name || ''}">
        <div class="character-header">
          <span class="character-icon">${r.icon || '💬'}</span>
          <div class="character-titles">
            <span class="character-name">${r.name || r.role}</span>
            <span class="character-role">${r.title || r.role}</span>
          </div>
        </div>
        <p class="character-desc">${r.personality || r.description || ''}</p>
      </div>
    `).join('');

    const initialInfoHtml = (p.initial_info || []).map(info => `<li>${info}</li>`).join('');

    container.innerHTML = `
      <div class="patient-info-section">
        <h4>対象患者・事例</h4>
        <p><strong>年齢・性別:</strong> ${p.age ? `${p.age}歳 ${p.gender || ''}` : (p.gender || '該当事例')}</p>
        <p><strong>主診断・状況:</strong> ${p.primary_disease || ''}</p>
      </div>
      <div class="patient-info-section">
        <h4>背景・経緯</h4>
        <p>${p.background || ''}</p>
      </div>
      <div class="patient-info-section">
        <h4>初期情報・共有事項</h4>
        <ul id="patient-dynamic-info-list">
          ${initialInfoHtml}
        </ul>
      </div>
      <div class="patient-info-section">
        <h4>カンファレンス参加メンバー</h4>
        <div class="character-list">
          ${rolesHtml}
        </div>
      </div>
    `;
  },

  addSidebarInfo(infoText) {
    const cleanText = String(infoText || '').trim();
    if (!cleanText) return;
    const normKey = cleanText.replace(/\s+/g, '');
    if (this.addedSidebarInfos.has(normKey)) return;
    this.addedSidebarInfos.add(normKey);

    const list = document.getElementById('patient-dynamic-info-list');
    if (list) {
      const li = document.createElement('li');
      li.textContent = cleanText;
      li.style.color = '#d73a49';
      li.style.fontWeight = 'bold';
      li.style.opacity = '0';
      li.style.transition = 'opacity 0.5s ease-in';
      list.appendChild(li);
      
      setTimeout(() => {
        li.style.opacity = '1';
      }, 50);
    }
  },

  setupModal() {
    // 将来のUI拡張用
  }
};
