import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

const BUDGET_MAP: Record<string, { label: string; maxTwd: number }> = {
  under_80: { label: '80元以下', maxTwd: 80 },
  under_100: { label: '100元以下', maxTwd: 100 },
  under_150: { label: '150元以下', maxTwd: 150 },
};

const PORTION_MAP: Record<string, string> = {
  small: '少量',
  medium: '適中',
  large: '較多',
};

const HEALTH_MAP: Record<string, string> = {
  light: '清淡少油',
  balanced: '營養均衡',
  high_protein: '高蛋白',
};

const RECOMMENDATION_SCHEMA = {
  type: 'object',
  properties: {
    status: {
      type: 'string',
      enum: ['recommended', 'conflict'],
      description:
        '若使用者的條件互相矛盾或明顯難以同時達成（例如「80元以下」又要求「大份牛排」、「清淡少油」又要求「炸物重鹹」、「少量」又要求「超大份吃到撐」），必須回傳 conflict；條件可合理整合並達成時回傳 recommended。',
    },
    conflictMessage: {
      type: 'string',
      description: '當 status 為 conflict 時，以親切繁體中文清楚指出哪幾個條件互相衝突；recommended 時留空字串。',
    },
    conflictSuggestion: {
      type: 'string',
      description: '當 status 為 conflict 時，提供具體、可調整條件的建議（繁體中文）；recommended 時留空字串。',
    },
    mealName: {
      type: 'string',
      description: '當 status 為 recommended 時填寫繁體中文午餐餐點名稱；conflict 時留空字串。',
    },
    estimatedPrice: {
      type: 'string',
      description:
        '當 status 為 recommended 時填寫明確標示「估計」的新台幣價格範圍或金額，且需符合預算條件（例如：約 70～80 元（估計））；conflict 時留空字串。',
    },
    portionNote: {
      type: 'string',
      description: '當 status 為 recommended 時填寫符合份量需求的簡短繁體中文說明；conflict 時留空字串。',
    },
    healthFeature: {
      type: 'string',
      description: '當 status 為 recommended 時填寫符合健康需求的繁體中文特色說明；conflict 時留空字串。',
    },
    reason: {
      type: 'string',
      description: '當 status 為 recommended 時填寫 1～2 句親切的推薦原因，說明如何同時符合選取條件與手動輸入需求；conflict 時留空字串。',
    },
  },
  required: [
    'status',
    'conflictMessage',
    'conflictSuggestion',
    'mealName',
    'estimatedPrice',
    'portionNote',
    'healthFeature',
    'reason',
  ],
};

interface RecommendationPayload {
  mealName: string;
  estimatedPrice: string;
  portionNote: string;
  healthFeature: string;
  reason: string;
}

interface RawGeminiResult {
  status: 'recommended' | 'conflict';
  conflictMessage: string;
  conflictSuggestion: string;
  mealName: string;
  estimatedPrice: string;
  portionNote: string;
  healthFeature: string;
  reason: string;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function isValidGeminiResult(value: unknown): value is RawGeminiResult {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  if (obj.status === 'conflict') {
    return (
      typeof obj.conflictMessage === 'string' && obj.conflictMessage.trim().length > 0
    );
  }
  if (obj.status === 'recommended') {
    return (
      typeof obj.mealName === 'string' &&
      obj.mealName.trim().length > 0 &&
      typeof obj.estimatedPrice === 'string' &&
      obj.estimatedPrice.trim().length > 0 &&
      typeof obj.portionNote === 'string' &&
      obj.portionNote.trim().length > 0 &&
      typeof obj.healthFeature === 'string' &&
      obj.healthFeature.trim().length > 0 &&
      typeof obj.reason === 'string' &&
      obj.reason.trim().length > 0
    );
  }
  return false;
}

function sanitizeCustomText(value: unknown): string {
  if (typeof value !== 'string') {
    return '';
  }
  return value.trim().replace(/\s+/g, ' ').slice(0, 100);
}

function buildCategoryLine(
  categoryName: string,
  presetText: string | null,
  customText: string
): string {
  if (presetText && customText) {
    return `- ${categoryName}：快速選項「${presetText}」＋ 使用者補充「${customText}」（請整合兩者；若兩者互相矛盾請標記 conflict）`;
  }
  if (presetText) {
    return `- ${categoryName}：${presetText}`;
  }
  if (customText) {
    return `- ${categoryName}（自由輸入）：${customText}`;
  }
  return `- ${categoryName}：未特別指定（請依其他條件給出對大學生合理的選擇）`;
}

function formatPriceEstimate(price: string): string {
  const cleaned = price.trim();
  if (cleaned.includes('估計')) {
    return cleaned;
  }
  return `${cleaned}（估計）`;
}

function extractApiErrorMessage(err: unknown): { status: number; message: string } {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const lower = rawMessage.toLowerCase();

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('invalid api key') ||
    lower.includes('403')
  ) {
    return {
      status: 502,
      message: 'Gemini API 金鑰無效或沒有權限，請在 Settings > Secrets 面板確認 GEMINI_API_KEY 設定。',
    };
  }

  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message: '目前 AI 呼叫次數已達配額上限，請稍後再試一次。',
    };
  }

  if (lower.includes('404') || lower.includes('not_found')) {
    return {
      status: 502,
      message: '目前無法連線到指定的 Gemini 模型，請稍後再試。',
    };
  }

  if (lower.includes('timeout') || lower.includes('timed out') || lower.includes('etimedout')) {
    return {
      status: 504,
      message: 'AI 推薦服務回覆逾時，請稍後再試一次。',
    };
  }

  return {
    status: 502,
    message: 'AI 推薦服務暫時發生錯誤，未能產生推薦結果，請稍後再試。',
  };
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));

app.post('/api/lunch-recommend', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as {
    budgetPreset?: unknown;
    budgetCustom?: unknown;
    portionPreset?: unknown;
    portionCustom?: unknown;
    healthPreset?: unknown;
    healthCustom?: unknown;
    // Backward compatibility with previous request fields
    budget?: unknown;
    portion?: unknown;
    health?: unknown;
    previousMeals?: unknown;
  };

  const budgetKey =
    typeof body.budgetPreset === 'string'
      ? body.budgetPreset
      : typeof body.budget === 'string'
        ? body.budget
        : '';
  const portionKey =
    typeof body.portionPreset === 'string'
      ? body.portionPreset
      : typeof body.portion === 'string'
        ? body.portion
        : '';
  const healthKey =
    typeof body.healthPreset === 'string'
      ? body.healthPreset
      : typeof body.health === 'string'
        ? body.health
        : '';

  const budgetPreset = budgetKey ? (BUDGET_MAP[budgetKey] ?? null) : null;
  const portionPreset = portionKey ? (PORTION_MAP[portionKey] ?? null) : null;
  const healthPreset = healthKey ? (HEALTH_MAP[healthKey] ?? null) : null;

  if ((budgetKey && !budgetPreset) || (portionKey && !portionPreset) || (healthKey && !healthPreset)) {
    res.status(400).json({
      error: '快速選項參數不正確，請重新選擇後再試一次。',
    });
    return;
  }

  const budgetCustom = sanitizeCustomText(body.budgetCustom);
  const portionCustom = sanitizeCustomText(body.portionCustom);
  const healthCustom = sanitizeCustomText(body.healthCustom);

  const hasAnyCondition = Boolean(
    budgetPreset || budgetCustom || portionPreset || portionCustom || healthPreset || healthCustom
  );

  if (!hasAnyCondition) {
    res.status(400).json({
      error: '請至少選擇一個快速選項或輸入一項需求，再讓 AI 幫你推薦喔。',
    });
    return;
  }

  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error:
        'AI 服務尚未完成串接（未偵測到有效的 GEMINI_API_KEY）。請在 Settings > Secrets 面板設定金鑰後再試。',
    });
    return;
  }

  const previousMeals = Array.isArray(body.previousMeals)
    ? body.previousMeals
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim().slice(0, 40))
        .slice(-15)
    : [];

  const avoidLine =
    previousMeals.length > 0
      ? `\n若條件沒有衝突，請務必推薦與以下已推薦過的餐點**不同**的新選擇：${previousMeals.join('、')}。`
      : '';

  const budgetLabel = budgetPreset
    ? `${budgetPreset.label}（上限不得超過 ${budgetPreset.maxTwd} 元新台幣）`
    : null;

  const prompt = [
    '請根據以下使用者的條件，為台灣大學生推薦一份適合今天中午吃的午餐：',
    buildCategoryLine('預算', budgetLabel, budgetCustom),
    buildCategoryLine('份量', portionPreset, portionCustom),
    buildCategoryLine('健康需求', healthPreset, healthCustom),
    avoidLine,
    '',
    '重要判斷規則：',
    '1. 先檢查所有「快速選項」與「自由輸入」之間是否互相矛盾，或明顯難以在台灣校園周邊／超商同時達成（例如：預算 80 元以下卻要求 150 元以上的餐點或大份牛排、份量少量卻要求吃到撐超大份、清淡少油卻要求炸物重油重鹹）。',
    '2. 若有明顯衝突，請不要硬湊餐點，直接將 status 設為 "conflict"，用親切清楚的語氣在 conflictMessage 說明衝突之處，並在 conflictSuggestion 提出調整建議；其餘餐點欄位留空字串。',
    '3. 若沒有衝突（包含可自然整合的補充條件，例如「100元以下」＋「不要超過 90 元」視為不超過 90 元），請將 status 設為 "recommended"，以台灣常見餐點推薦，並在 estimatedPrice 明確標示為「估計」。',
    '4. 請只輸出符合 JSON Schema 的內容。',
  ]
    .filter((line) => line !== undefined)
    .join('\n');

  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  try {
    const interactionPromise = ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        '你是 LifeMate 的繁體中文午餐選擇助手，語氣溫暖簡約、貼近台灣大學生生活。你會同時讀取使用者的快速選項與手動輸入需求並妥善整合；若條件彼此衝突或難以同時達成，你必須誠實回傳 conflict 提醒使用者調整條件，而不是硬塞不符合的推薦。所有輸出欄位皆須使用繁體中文，且推薦餐點價格務必標示為估計。',
      input: prompt,
      store: false,
      generation_config: {
        thinking_level: 'minimal',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: RECOMMENDATION_SCHEMA,
      },
    });
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        reject(new Error('Request timeout after 85000ms'));
      }, 85000);
    });
    const interaction = await Promise.race([interactionPromise, timeoutPromise]);

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({
        error: 'AI 沒有回傳推薦內容，請再試一次。',
      });
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      res.status(502).json({
        error: 'AI 回傳的資料格式無法解析，請再試一次。',
      });
      return;
    }

    if (!isValidGeminiResult(parsed)) {
      res.status(502).json({
        error: 'AI 回傳的推薦欄位不完整，請再試一次。',
      });
      return;
    }

    if (parsed.status === 'conflict') {
      res.json({
        status: 'conflict',
        conflict: {
          message: parsed.conflictMessage.trim(),
          suggestion:
            parsed.conflictSuggestion.trim() || '可以試著放寬其中一項條件，或移除互相衝突的文字描述後再試一次。',
        },
      });
      return;
    }

    const recommendation: RecommendationPayload = {
      mealName: parsed.mealName.trim(),
      estimatedPrice: formatPriceEstimate(parsed.estimatedPrice),
      portionNote: parsed.portionNote.trim(),
      healthFeature: parsed.healthFeature.trim(),
      reason: parsed.reason.trim(),
    };

    res.json({
      status: 'recommended',
      recommendation,
    });
  } catch (err) {
    console.error('Gemini lunch recommendation error:', err instanceof Error ? err.message : err);
    const { status, message } = extractApiErrorMessage(err);
    res.status(status).json({ error: message });
  } finally {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
  }
});

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LifeMate server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
