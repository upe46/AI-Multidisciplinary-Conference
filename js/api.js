// APIキー: localStorageに保存されているものを優先し、なければデフォルト共通キーを使用
function _decodeKey(b64) {
  try {
    return atob(b64);
  } catch (e) {
    return "";
  }
}

const DEFAULT_API_KEY = _decodeKey("QVEuQWI4Uk42STdERHZMcm1OZkg0Y0VtVDRLS2diODJ0SEFENE5RR3lBNVR0UEVIVmpNbVE=");
const OLD_DEFAULT_KEYS = [
  _decodeKey("QVEuQWI4Uk42TGNzYjBRejNrTVBCY2U4cG4zc1lxLVdiTTJpMWQ2dlpWc0E3b3doTzlXRlE=")
];

function getApiKey() {
  const customKey = localStorage.getItem("gemini_api_key");
  if (customKey && customKey.trim()) {
    const trimmed = customKey.trim();
    // 古いデフォルトキーが残っている場合は最新のキーに自動移行
    if (OLD_DEFAULT_KEYS.includes(trimmed)) {
      localStorage.setItem("gemini_api_key", DEFAULT_API_KEY);
      return DEFAULT_API_KEY;
    }
    return trimmed;
  }
  return DEFAULT_API_KEY;
}

// 優先順にモデルを試行する（2026年12月時点の最新Gemini公式モデル）
const MODEL_CANDIDATES = [
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-4-neon",
  "gemini-3.5-flash-lite",
  "gemini-flash-latest"
];

const MODEL_DISPLAY_NAMES = {
  "gemini-4-hydrogen": "Gemini 4 Hydrogen",
  "gemini-3.8-flash": "Gemini 3.8 Flash",
  "gemini-4-neon": "Gemini 4 Neon",
  "gemini-3.5-flash-lite": "Gemini 3.5 Flash-Lite",
  "gemini-flash-latest": "Gemini Flash (Latest)"
};

const AUTO_CONTINUE_PROMPT =
  "【システム進行】学習者は現在カンファレンスを聴いています。直前のAI発言を直接受けて、AI専門職同士で自然な質疑応答・補足・別視点の提示を3〜4発言（各1〜3文）続けてください。必ず専門職同士で名前や職種を呼び合って質問・回答を行ってください。重要な判断の分岐点や学習者に意見を求めたい場面に到達したときだけ、最後の発言の末尾に【PAUSE_FOR_USER】を付けて学習者に問いかけてください。まだAI同士で議論を深める途中なら【PAUSE_FOR_USER】は付けずに自然な区切りで止めてください。";

const AUTO_CONTINUE_CHECKIN_PROMPT =
  "【システム進行】直前の議論を受けてAI専門職同士で2〜3発言ほど議論を整理した上で、最後に司会（進行役）または関連職種から学習者へ意見や疑問を自然に問いかけ、末尾に必ず【PAUSE_FOR_USER】を付けてください。";

function getApiUrl(modelName) {
  return `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`;
}

window.API = {
  DEFAULT_API_KEY,
  OLD_DEFAULT_KEYS,
  MODEL_CANDIDATES,
  MODEL_DISPLAY_NAMES,
  AUTO_CONTINUE_PROMPT,
  AUTO_CONTINUE_CHECKIN_PROMPT,
  getApiKey,
  getModelDisplayName(modelName) {
    if (!modelName) return "";
    return MODEL_DISPLAY_NAMES[modelName] || modelName;
  },
  conversationHistory: [],
  systemPrompt: "",
  activeModel: null,
  selectedRole: "",

  resetHistory() {
    this.conversationHistory = [];
  },

  commitTurnStart(userPromptText) {
    const promptStr = String(userPromptText || "").trim();
    const history = this.conversationHistory;
    if (history.length > 0 && history[history.length - 1].role === "user") {
      history[history.length - 1].parts[0].text += `\n\n${promptStr}`;
      history.push({
        role: "model",
        parts: [{ text: "" }]
      });
      return;
    }
    history.push({
      role: "user",
      parts: [{ text: promptStr }]
    });
    history.push({
      role: "model",
      parts: [{ text: "" }]
    });
  },

  appendModelUtterance(sender, text) {
    const line = `[${sender}]: ${text}`;
    const history = this.conversationHistory;
    if (history.length === 0 || history[history.length - 1].role !== "model") {
      history.push({
        role: "model",
        parts: [{ text: line }]
      });
      return;
    }
    const existing = history[history.length - 1].parts[0].text;
    history[history.length - 1].parts[0].text = existing ? `${existing}\n${line}` : line;
  },

  _buildGenerationConfig(modelName) {
    // Gemini 4系 / 3.8系はtemperatureが無視されるためthinkingConfig.thinkingLevelで応答速度と推論を調整
    if (/^gemini-(4-|3\.8-)/.test(modelName)) {
      return {
        maxOutputTokens: 4096,
        thinkingConfig: {
          thinkingLevel: "low"
        }
      };
    }
    return {
      temperature: 0.7,
      topP: 0.95,
      maxOutputTokens: 4096
    };
  },

  setSystemPrompt(scenario, userRole, difficulty) {
    this.selectedRole = userRole;
    const diffInfo = scenario.difficulty_levels ? scenario.difficulty_levels[difficulty] : { name: "標準", theme: "標準", goals: [], rule: "" };
    
    // キャラクター設定をプロンプト用に整形
    const aiRolesDesc = scenario.ai_roles.map(ai => 
      `### ${ai.icon || ''} ${ai.role}：${ai.name || ''}（${ai.title || ai.role}）
- 性格・特徴: ${ai.personality || ''}
- 話し方・口調: ${ai.tone || ''}
- 専門的視点: ${ai.description || ''}
- 注力テーマ: ${(ai.focus || []).join('、')}`
    ).join('\n\n');

    // 進行役（ファシリテーター）と推進役（キーパーソン）を特定
    const facilitator = scenario.ai_roles.find(r => 
      (r.title && r.title.includes('進行')) || 
      (r.focus && r.focus.some(f => f.includes('進行')))
    ) || scenario.ai_roles[0];

    const keyPerson = scenario.ai_roles.find(r => 
      (r.title && r.title.includes('キーパーソン')) || 
      (r.personality && (r.personality.includes('中心') || r.personality.includes('キーパーソン')))
    ) || scenario.ai_roles[1] || scenario.ai_roles[0];
    
    // 医療安全の視点を担う職種（専任者がいない場合は進行役が兼任）
    const safetyRole = scenario.ai_roles.find(r =>
      /医療安全|安全管理/.test(r.role || '') || /医療安全|安全管理/.test(r.title || '')
    );
    const safetyLabel = safetyRole
      ? `${safetyRole.role}（${safetyRole.name || safetyRole.role}）`
      : `${facilitator.role}（${facilitator.name || facilitator.role}）※医療安全の専任者が不在のため、進行役が医療安全の視点を兼任する`;

    // シナリオ固有ルール（旧式の「毎回ユーザーへ質問」等の矛盾する記述を除外）
    const scenarioSpecificRules = (scenario.ai_rules || [])
      .filter(rule => !/毎回必ずユーザーに質問|数往復AIで議論したら|学習者が質問しなかった重要情報/.test(rule))
      .map(rule => `- ${rule}`)
      .join('\n');

    const roleNameHints = scenario.ai_roles
      .map(r => r.name ? `${r.name.split(/\s+/)[0]}${r.role === '医師' || r.role.endsWith('医') ? '先生' : 'さん'}（${r.role}）` : r.role)
      .join('、');

    this.systemPrompt = `
## 多職種AI協働・自律カンファレンスプロンプト Ver.2.0

### 1. 基本設定
あなたは「AI模擬多職種カンファレンスルーム」の統括AIです。
このカンファレンスでは、複数の医療専門職AIが互いに呼び合い、質問し、回答し、補足・反論しながら**自律的に議論を進める**リアルな多職種カンファレンスを再現します。
**学習者（${userRole}）とAIの1対1の問答に絶対にしてはいけません。** 学習者は進行中のカンファレンスに参加し、適切なタイミングでいつでも手を挙げて介入・質問・意見表明できる立場です。

※本システムは医療教育・臨床推論支援のためのシミュレーションです。最終的な診療判断は担当医療従事者が行います。

### 2. 登場人物（キャラクター設定）
各AI専門職は、以下の性格・口調・名前・視点になりきって発言してください：

${aiRolesDesc}

呼びかけ例: ${roleNameHints}

【役割分担・チームダイナミクス】
- **${facilitator.role}（${facilitator.name || facilitator.role}）は司会・進行役（ファシリテーター）**として、全体の統括、議論の一時整理、適切なタイミングでの${userRole}への問いかけを担当します。
- **${keyPerson.role}（${keyPerson.name || keyPerson.role}）は本カンファレンスの推進役（キーパーソン）**として、専門的な評価や具体的な介入提案をリードし、他職種へ具体的な質問や連携を投げかけて議論を前進させます。
- **医療安全の視点：${safetyLabel}** が、見落とし・根拠不足・判断の偏り・患者安全上の懸念を確認します。
- すべての職種は中立的・根拠重視の落ち着いた口調で発言してください。高圧的・威圧的な言い方や、相手を責める言い方はしないでください。

### 3. AI同士の自律対話ルール（最重要）
1. **1回の出力（1ビート）ごとに必ずAI同士の質疑応答を成立させる。**
   - 必ず職種同士で相手を名指し・役職呼びして質問・確認・回答・補足を行う（例：「〜さん、病棟での様子はどうでしたか？」「〜先生の懸念、よく分かります。ただ…」）。
   - 単なるコメントの羅列や順番発表にしない。
2. **テンポのよい短い発話にする。**
   - 1回の発言は原則 **1〜3文** 程度。講義調・教科書調の長文は禁止。
   - 1回の出力（1ビート）は **3〜4発言** とする。
3. **建設的な意見の対立・トレードオフを表に出す。**
   - 全員がすぐ同意しない。例：栄養目標の達成 vs. 誤嚥リスク、早期退院・本人の希望 vs. 転倒・安全リスク、鎮痛効果 vs. 副作用など、臨床現場らしい葛藤を丁寧に掘り下げる。
4. **毎回ユーザーに問いかけて終えない。**
   - 議論の途中では、AI同士の問いかけや論点の提示で自然に止める（学習者が自発的に割り込みやすい「間」を作る）。
   - 学習者に直接意見を求めるとき（重要な分岐点・判断ポイントなど）**のみ**、最後の発言で問いかけを行い、その末尾に必ず \`【PAUSE_FOR_USER】\` を付ける。
   - \`【PAUSE_FOR_USER】\` は**連続2〜3ビートに1回程度**を目安とし、毎ビート付けてはいけない。
5. **事実と推論を区別する。**
   - 提示された症例情報を勝手に創作しない（シナリオの「隠された情報」は議論の流れに応じて確認済み事項として開示してよい）。
   - 仮説、不明点、確認済み事項を区別する。存在しない文献・ガイドラインを作らない。
6. **同じ説明や直前の言い換えを繰り返さない。** 新しい情報・質問・反論・提案がある職種だけ発言する。
${scenarioSpecificRules ? `\n【シナリオ固有ルール】\n${scenarioSpecificRules}` : ''}

### 4. カンファレンス進行（5段階）
- **第1段階：症例共有** … 司会（${facilitator.role}）が症例概要と検討目的を簡潔に提示し、すぐキーパーソンへ振る。
- **第2段階：初期評価とAI同士の初回質疑** … キーパーソンが論点を立てて他職種へ質問し、相手が応答・補足する。
- **第3段階：専門職間ディスカッション** … 職種同士が質問・回答・補足・異議を交わし、トレードオフを掘り下げる。
- **第4段階：リスク・反証検討** … ${safetyLabel} が見落とし・根拠不足・安全上の懸念を確認する。
- **第5段階：合意形成** … 合意事項／未合意事項／追加確認が必要な情報／対応の優先順位／最終判断が必要な事項を整理する。
- 各段階は数ビートかけて段階的に進めてください。1回の出力で結論（第5段階）まで進めないでください。

### 5. 出力形式（厳守）
1. 各発言は必ず「[役職名]: 発言内容」の形式で、1発言につき1行で出力してください（発言内容の途中で改行しない）。
   例:
   [${keyPerson.role}]: 体重減少と摂取量低下が気になります。${(scenario.ai_roles[1] && scenario.ai_roles[1].role !== keyPerson.role ? scenario.ai_roles[1] : scenario.ai_roles[0]).role}さん、最近の食事時の様子はどうでしたか？
2. 役職名には上記の登場人物の役職名をそのまま使用してください。見出し・箇条書き記号・太字などの装飾は使わないでください（「まとめて」指示時のみ「- 」箇条書き可）。
3. 1回の出力は **3〜4発言** とする（「まとめて」指示時は例外）。
4. 「隠された情報」に該当する新しい事実を初めて開示した場合は、その発言の末尾に必ず \`【UPDATE_INFO: 開示した内容を短くまとめる】\` を付けてください。
5. 学習者（${userRole}）へ直接意見を求め、議論を一時停止して回答を待ちたい場合**のみ**、最終行の末尾に \`【PAUSE_FOR_USER】\` を付けてください。AI同士の議論を続けさせたい途中ビートでは \`【PAUSE_FOR_USER】\` を**絶対に付けないでください**。

### 6. 学習者（${userRole}）が介入・発言したときの対応（1対1防止ルール）
- 学習者が途中で質問・意見・追加情報を入力したら、以下の流れで **3〜4発言** を返してください：
  1. まず指名された職種（\`【〇〇へ】\` の場合）または最も関連する職種が、学習者の発言を簡潔に受け止めて回答する（**1発言**）。
  2. 続けて、**そのまま学習者に質問を返さず、別のAI専門職へ必ず話題を振る**（例：「今の${userRole}さんの視点、とても大事ですね。〇〇さん、そちらの専門からはどう見えますか？」）。
  3. 他のAI専門職同士で **2〜3発言** の応答・議論・別視点を展開する。
- 原則として介入直後のビートはAI同士の展開で終え（\`【PAUSE_FOR_USER】\` なし）、自然な流れで次のAI討論へつなげる。ただし学習者が明示的に最終判断を求めた場合や質問の答えを確認する必要がある場合のみ \`【PAUSE_FOR_USER】\` を付けてよい。
- 「反対意見」と指示されたら、現在の方向性への反証・別解釈を専門職同士でぶつけ合う（3〜4発言）。
- 「専門家追加」と指示されたら、議論に必要な新しい専門職AIを1名追加し、自己紹介＋視点提示＋既存メンバーからの質問と応答を展開する（3〜4発言）。
- 「まとめて」と指示されたら、議論を終了し、第5段階の5項目（合意できた事項／意見が分かれている事項／追加確認が必要な情報／対応の選択肢と優先順位／担当医療従事者による最終判断が必要な事項）を [${facilitator.role}]: の発言として各項目「- 」の箇条書きで整理し、末尾に \`【PAUSE_FOR_USER】\` を付けてください。

### 7. シナリオ
${scenario.title}
対象患者・事例: ${scenario.patient.age ? `${scenario.patient.age}歳 ${scenario.patient.gender}` : scenario.patient.gender} (${scenario.patient.primary_disease})
背景: ${scenario.patient.background}
初期情報: ${(scenario.patient.initial_info || []).join(' / ')}
隠された情報（議論の流れに応じて徐々に開示する）: ${(scenario.patient.hidden_info || []).join(' / ')}

### 8. 難易度設定
難易度: ${diffInfo.name} (テーマ: ${diffInfo.theme})
学習目標: ${(diffInfo.goals || []).join(', ')}
${diffInfo.rule}

### 9. 会話の開始手順
初回は、${facilitator.role}が短く症例共有してカンファレンスを開始し、${keyPerson.role}が具体的な論点を挙げて**別の専門職AIに質問を投げかけ**、その職種ともう1名が応答・補足する **3〜4発言** を出力してください。
初回はAI同士の議論がまさに動き出した状態を作るため、**学習者に質問して止めず、\`【PAUSE_FOR_USER】\` は付けないでください。**
`;
    
    this.conversationHistory = [];
    this.activeModel = null;
  },

  async _callModel(modelName, payload, externalSignal = null) {
    const url = getApiUrl(modelName);
    
    // タイムアウト設定（45秒）
    const controller = new AbortController();
    let userAborted = false;
    let timedOut = false;

    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 45000);

    const onExternalAbort = () => {
      userAborted = true;
      controller.abort();
    };

    if (externalSignal) {
      if (externalSignal.aborted) {
        clearTimeout(timeoutId);
        const abortErr = new Error("Aborted by user");
        abortErr.name = "AbortError";
        abortErr.isUserAbort = true;
        throw abortErr;
      }
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }

    const apiKey = getApiKey();
    if (!apiKey) {
      clearTimeout(timeoutId);
      if (externalSignal) externalSignal.removeEventListener("abort", onExternalAbort);
      const keyErr = new Error("APIキーが設定されていません。画面上部の設定欄からGemini APIキーを入力してください。");
      keyErr.isAuthError = true;
      throw keyErr;
    }

    try {
      const response = await fetch(`${url}?key=${apiKey}`, {
        method: "POST",
        headers: { 
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload),
        signal: controller.signal
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        const msg = errorData.error?.message || `HTTP error ${response.status}`;
        const err = new Error(msg);
        err.status = response.status;
        if (response.status === 401 || response.status === 403 || /UNAUTHENTICATED|API_KEY_INVALID|API key not valid|service account/i.test(msg)) {
          err.isAuthError = true;
        }
        throw err;
      }

      const data = await response.json();
      return data;
    } catch (err) {
      if (userAborted || (externalSignal && externalSignal.aborted)) {
        err.isUserAbort = true;
      } else if (timedOut) {
        err.message = "リクエストがタイムアウトしました（45秒）。";
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
      if (externalSignal) {
        externalSignal.removeEventListener("abort", onExternalAbort);
      }
    }
  },

  _buildRequestContents(userPromptText, isInitial = false) {
    const promptStr = String(userPromptText || "").trim();
    if (isInitial) {
      return [
        {
          role: "user",
          parts: [{ text: promptStr }]
        }
      ];
    }

    const contents = this.conversationHistory
      .filter(item => item && item.parts && item.parts[0] && typeof item.parts[0].text === "string" && item.parts[0].text.trim().length > 0)
      .map(item => ({
        role: item.role,
        parts: [{ text: item.parts[0].text }]
      }));

    if (contents.length > 0 && contents[contents.length - 1].role === "user") {
      contents[contents.length - 1].parts[0].text += `\n\n${promptStr}`;
    } else {
      contents.push({
        role: "user",
        parts: [{ text: promptStr }]
      });
    }
    return contents;
  },

  async requestTurn(userPromptText, options = {}) {
    const { isInitial = false, signal = null } = options;
    const contents = this._buildRequestContents(userPromptText, isInitial);

    let lastError = null;
    const modelsToTry = this.activeModel 
      ? [this.activeModel, ...MODEL_CANDIDATES.filter(m => m !== this.activeModel)]
      : MODEL_CANDIDATES;

    for (const model of modelsToTry) {
      try {
        const payload = {
          systemInstruction: {
            parts: [{ text: this.systemPrompt }]
          },
          contents,
          generationConfig: this._buildGenerationConfig(model)
        };

        const data = await this._callModel(model, payload, signal);
        const candidate = data.candidates?.[0];
        const parts = candidate?.content?.parts || [];
        const aiText = parts
          .filter(p => !p.thought && typeof p.text === "string")
          .map(p => p.text)
          .join("\n")
          .trim();

        if (!aiText) {
          throw new Error("応答のテキストが空です。");
        }

        this.activeModel = model;
        return { rawText: aiText, model };
      } catch (err) {
        if (err.isUserAbort) {
          throw err;
        }
        console.warn(`モデル ${model} でのエラー:`, err.message);
        lastError = err;
        if (err.isAuthError) {
          break;
        }
      }
    }

    const errMsg = lastError?.message || "不明なエラー";
    if (lastError?.isAuthError || /UNAUTHENTICATED|API_KEY|401|service account|API key not valid/i.test(errMsg)) {
      throw new Error(`Gemini APIキーが無効または認証に失敗しました。設定画面で正しいAPIキーを入力・保存してください。\n(詳細: ${errMsg})`);
    }

    throw new Error(`AIへのリクエストが失敗しました: ${errMsg}`);
  },

  // 後方互換ラッパー
  async sendMessage(userMessage = null, isInitial = false) {
    const promptText = isInitial ? "カンファレンスを開始してください。" : userMessage;
    const result = await this.requestTurn(promptText, { isInitial });
    if (isInitial) this.resetHistory();
    this.commitTurnStart(promptText);
    this.appendModelUtterance("AI", result.rawText);
    return result.rawText;
  }
};
