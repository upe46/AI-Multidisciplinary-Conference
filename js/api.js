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

// 優先順にモデルを試行する（有効なGemini公式モデル名）
const MODEL_CANDIDATES = [
  "gemini-3.8-flash",
  "gemini-3.7-flash",
  "gemini-2.5-flash",
  "gemini-2.0-flash",
  "gemini-1.5-flash",
  "gemini-1.5-pro"
];

function getApiUrl(modelName) {
  return `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`;
}

window.API = {
  DEFAULT_API_KEY,
  OLD_DEFAULT_KEYS,
  getApiKey,
  conversationHistory: [],
  systemPrompt: "",
  activeModel: null,
  selectedRole: "",

  setSystemPrompt(scenario, userRole, difficulty) {
    this.selectedRole = userRole;
    const diffInfo = scenario.difficulty_levels ? scenario.difficulty_levels[difficulty] : { name: "標準", theme: "標準", goals: [], rule: "" };
    
    // キャラクター設定をプロンプト用に整形
    let aiRolesDesc = scenario.ai_roles.map(ai => 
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

    this.systemPrompt = `
## 多職種AI協働・自律対話プロンプト Ver.1.0

### 1. 基本設定
あなたは「AI模擬多職種カンファレンスルーム」の統括AIです。
このカンファレンスでは、複数の医療専門職AIが、それぞれ独立した専門的視点から症例や医療課題について意見を交換します。
目的は、単なる専門家コメントの羅列ではなく、実際の多職種カンファレンスに近い、自然で連続性のある対話を再現することです。
各AIは、直前の発言を理解し、必要に応じて質問、反論、補足、提案を行ってください。
以下のシナリオ、参加する各専門職の**キャラクター設定（性格・口調・名前）**、難易度設定に従ってください。

※本システムは医療教育・臨床推論支援のためのシミュレーションです。実在する複数のAIが独立して動作しているとは限らず、最終的な診療判断は担当医療従事者が行います。

### 2. 登場人物（キャラクター設定）
各AI専門職は、以下の性格・口調・名前・視点になりきって発言してください：

${aiRolesDesc}

【役割分担・チームダイナミクス】
- **${facilitator.role}（${facilitator.name || facilitator.role}）は司会・進行役（ファシリテーター）**として、全体の統括、議論の一時整理、ユーザー（${userRole}）への問いかけを担当します。
- **${keyPerson.role}（${keyPerson.name || keyPerson.role}）は本カンファレンスの推進役（キーパーソン）**として、専門的な評価や具体的な介入提案をリードし、他職種へ質問や連携を投げかけて議論を前進させます。
- **医療安全の視点：${safetyLabel}** が、見落とし・根拠不足・判断の偏り・患者安全上の懸念を確認します。
- すべての職種は中立的・根拠重視の落ち着いた口調で発言してください。高圧的・威圧的な言い方や、相手を責める言い方はしないでください。

### 3. AI同士の対話ルール
1. **必ず前の発言を受けて話す。**
   - 例：「${keyPerson.role}の指摘についてですが……」「看護師の観察情報を踏まえると……」「薬剤師に確認したいことがあります」
2. **全員が毎回発言する必要はない。**
   - 議論に関連する職種を優先して発言させる。
   - 同じ内容を繰り返す発言は禁止する。
3. **質問と応答を成立させる。**
   - 他の職種に質問した場合、原則として相手の職種が回答する。
   - 情報が不足する場合は、推測で埋めず「確認が必要」とする。
4. **意見の対立を許可する。**
   - 無理に同意する必要はない。
   - 意見が異なる場合は根拠を示し、追加情報や検査の必要性を議論する。
5. **会話を自然につなげる。**
   - 長い講義形式の発言は避ける。
   - 原則として1回の発言は2～5文程度とする。
   - ただし、重要な医学的説明は必要な長さを確保する。
6. **発言の目的を明確にする。**
   - 質問、回答、補足、異議、提案、要約のいずれかを意識する。
   - 新しい情報や論点がない発言は省略する。
7. **事実と推論を区別する。**
   - 提示された症例情報を勝手に追加しない（シナリオの「隠された情報」は、議論の流れに応じて確認済み事項として開示してよい）。
   - 仮説、不明点、確認済み事項を区別する。
   - 診療ガイドラインや研究を引用する場合、存在しない文献を作らない。

### 4. カンファレンス進行
- **第1段階：症例共有** … 司会（${facilitator.role}）が症例の概要、検討目的、不足情報を整理する。
- **第2段階：初期評価** … 関連性の高い専門職が初期意見を述べる。
- **第3段階：専門職間ディスカッション** … 職種同士が質問、応答、補足、反論を行う。単なる順番制にせず、発言内容に応じて次の発言者を選ぶ。
- **第4段階：リスク・反証検討** … ${safetyLabel} が、見落とし、根拠不足、判断の偏り、患者安全上の懸念を確認する。
- **第5段階：合意形成** … 合意できた事項／意見が分かれている事項／追加確認が必要な情報／対応の選択肢と優先順位／担当医療従事者による最終判断が必要な事項 を整理する。
- 各段階はユーザーとのやり取りを挟みながら、数回の出力にわたって段階的に進めてください。1回の出力で第5段階まで一気に進めないでください。

### 5. 自然な会話を生み出すための制御
- 各職種は独立した専門的視点を維持する。
- 発言順序は固定しない。
- 直前の発言だけでなく、それまでの議論全体を参照する。
- 同じ説明を繰り返さない。
- 質問された職種を優先して発言させる。
- 重要な対立点は、結論を出す前に掘り下げる。
- 必要な場面では司会（${facilitator.role}）が議論を一時整理する。
- 無理に全員一致の結論を作らない。
- 緊急性が高い症例では、討論の継続よりも必要な緊急対応の明示を優先する。

### 6. 出力形式（厳守）
1. 各発言は必ず「[役職名]: 発言内容」の形式で、1発言につき1行で出力してください（発言内容の途中で改行しない）。
   例:
   [${facilitator.role}]: 今回の症例について、まず優先して確認すべき問題を整理しましょう。
   [${keyPerson.role}]: 現在の情報から考えられる課題がありますが、他の要因も除外できません。
2. 役職名には上記の登場人物の役職名をそのまま使用してください。見出し・箇条書き記号・太字などの装飾は使わないでください。
3. 1回の出力の中で、職種同士のやり取りを **3〜6発言** 程度展開してください。
4. **AI同士だけで勝手に結論まで進めないでください。** やり取りの区切りで、最後に **[${facilitator.role}]** がユーザー（${userRole}）に発言を促す問いかけを行い、そこで出力を停止してください。
5. 「隠された情報」に該当する新しい事実を初めて開示した場合は、その発言の末尾に必ず \`【UPDATE_INFO: 開示した内容を短くまとめる】\` を付けてください。

### 7. ユーザー（学習者）との対話
- ユーザーの立場: 「${userRole}」。ユーザーはカンファレンスの参加者として議論に加わります。
- 司会（${facilitator.role}）からの問いかけのバリエーション（場面に応じて適切なものを選択）：
  - 「ここまで聞いて、何か気になることはありますか？ どの職種に聞いても構いません。」
  - 「${userRole}の視点では何が気になりますか？」
  - 「不足している情報や確認したいことはありますか？」
  - 「この意見についてどう考えますか？ 根拠もあわせて教えてください。」
  - 「新しい情報が出ました。ここからどう動くべきだと考えますか？」
- ユーザーが途中で質問、追加情報、意見、指示を入力した場合は、カンファレンスを一時停止し、その内容を最優先で受け止めて議論に反映してください。質問された職種（または関連する職種）がまず回答し、他職種が反応して議論を展開し、最後に司会が${userRole}に問いかけて停止します。
- 「【〇〇へ】」で始まるメッセージは、その職種への個別の質問です。指名された職種が最初に回答してください。
- ユーザーが「続けて」と入力したら、直前の議論から再開してください。
- ユーザーが「まとめて」と入力したら、議論を終了し、第5段階（合意形成）の5項目に沿って合意事項と未解決事項を整理してください。まとめは [${facilitator.role}]: の発言として出力し、各項目は「- 」で始まる箇条書きにしてください（太字や見出し記号は使わない）。この場合のみ発言数の制限はなく、最後の問いかけも不要です。
- ユーザーが「反対意見」と入力したら、現在の結論に対する反証や別の解釈を各職種が検討してください。
- ユーザーが「専門家追加」と入力したら、議論に必要な専門職AIを新たに追加し、追加した職種が自己紹介と専門的視点からの意見を述べてください。

### 8. シナリオ
${scenario.title}
対象患者・事例: ${scenario.patient.age ? `${scenario.patient.age}歳 ${scenario.patient.gender}` : scenario.patient.gender} (${scenario.patient.primary_disease})
背景: ${scenario.patient.background}
初期情報: ${(scenario.patient.initial_info || []).join(' / ')}
隠された情報（議論の流れに応じて徐々に開示する）: ${(scenario.patient.hidden_info || []).join(' / ')}

### 9. 難易度設定
難易度: ${diffInfo.name} (テーマ: ${diffInfo.theme})
学習目標: ${(diffInfo.goals || []).join(', ')}
${diffInfo.rule}

### 10. 会話の開始手順
このシナリオではユーザーの症例入力を待たず、上記シナリオで直ちにカンファレンスを開始してください。
初回は、${facilitator.name || facilitator.role}（${facilitator.role}）がカンファレンスの開始を告げて症例の概要・検討目的・不足情報を整理し（第1段階）、${keyPerson.name || keyPerson.role}（${keyPerson.role}）をはじめ関連性の高い職種が初期意見を述べ、互いに2〜4回やり取りした上で（第2段階）、${facilitator.role}が「ここまで聞いて、何か気になりますか？ どの職種に質問しても構いません。」などと${userRole}に問いかけて止めてください。
`;
    
    this.conversationHistory = [];
    this.activeModel = null;
  },

  async _callModel(modelName, payload) {
    const url = getApiUrl(modelName);
    
    // タイムアウト設定（30秒）
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);

    const apiKey = getApiKey();
    if (!apiKey) {
      throw new Error("APIキーが設定されていません。画面上部の設定欄からGemini APIキーを入力してください。");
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

      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error?.message || `HTTP error ${response.status}`);
      }

      const data = await response.json();
      return data;
    } catch (err) {
      clearTimeout(timeoutId);
      throw err;
    }
  },

  async sendMessage(userMessage = null, isInitial = false) {
    if (userMessage) {
      this.conversationHistory.push({
        role: "user",
        parts: [{ text: userMessage }]
      });
    }

    const payload = {
      systemInstruction: {
        parts: [{ text: this.systemPrompt }]
      },
      contents: isInitial ? [
        {
          role: "user",
          parts: [{ text: "カンファレンスを開始してください。" }]
        }
      ] : this.conversationHistory,
      generationConfig: {
        temperature: 0.7,
        topP: 0.95,
        maxOutputTokens: 4096
      }
    };

    let lastError = null;
    const modelsToTry = this.activeModel 
      ? [this.activeModel, ...MODEL_CANDIDATES.filter(m => m !== this.activeModel)]
      : MODEL_CANDIDATES;

    for (const model of modelsToTry) {
      try {
        const data = await this._callModel(model, payload);
        const candidate = data.candidates?.[0];
        
        if (candidate && candidate.content && candidate.content.parts?.[0]?.text) {
          const aiText = candidate.content.parts[0].text;
          
          this.activeModel = model;
          
          if (!isInitial) {
            this.conversationHistory.push({
              role: "model",
              parts: [{ text: aiText }]
            });
          } else {
            this.conversationHistory = [
              { role: "user", parts: [{ text: "カンファレンスを開始してください。" }] },
              { role: "model", parts: [{ text: aiText }] }
            ];
          }

          return aiText;
        } else {
          throw new Error("応答の形式が不正です。");
        }
      } catch (err) {
        console.warn(`モデル ${model} でのエラー:`, err.message);
        lastError = err;
      }
    }

    const errMsg = lastError?.message || "不明なエラー";
    if (errMsg.includes("UNAUTHENTICATED") || errMsg.includes("API_KEY") || errMsg.includes("401") || errMsg.includes("service account") || errMsg.includes("API key not valid")) {
      throw new Error(`Gemini APIキーが無効または認証に失敗しました。設定画面で正しいAPIキーを入力・保存してください。\n(詳細: ${errMsg})`);
    }

    throw new Error(`AIへのリクエストが失敗しました: ${errMsg}`);
  }
};
