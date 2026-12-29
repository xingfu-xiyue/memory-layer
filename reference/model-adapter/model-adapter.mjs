// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// reference/model-adapter/model-adapter.mjs
// 模型适配层（占位示例）：
// - 不内置密钥、不绑定厂商、不保存默认模型；
// - 使用者自己在环境变量里配置 API（见下）；
// - 只演示 OpenAI 兼容的 chat/completions 请求形状；别的 API 请按同一签名自行适配；
// - 模型输出只是文本/候选，不写书或胶囊——是否入栈由主窗 / 人决定。

export const MODEL_ENV = {
  baseUrl: 'MEMORY_MODEL_BASE_URL',
  apiKey: 'MEMORY_MODEL_API_KEY',
  model: 'MEMORY_MODEL_ID',
};

const clean = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const MAX_TIMEOUT_MS = 2147483647; // Node.js 定时器安全上限（2^31-1）

export function loadModelConfig(env = process.env) {
  return {
    baseUrl: clean(env?.[MODEL_ENV.baseUrl]),
    apiKey: clean(env?.[MODEL_ENV.apiKey]),
    model: clean(env?.[MODEL_ENV.model]),
  };
}

export function missingModelConfig(config) {
  const missing = [];
  if (!clean(config?.baseUrl)) missing.push(MODEL_ENV.baseUrl);
  if (!clean(config?.apiKey)) missing.push(MODEL_ENV.apiKey);
  if (!clean(config?.model)) missing.push(MODEL_ENV.model);
  return missing;
}

export function assertModelConfig(config) {
  const missing = missingModelConfig(config);
  if (missing.length) {
    throw new Error(
      `模型未配置：缺少 ${missing.join('、')}；请按自己的 API 在环境变量里填写（仓库不带密钥、不指定默认模型）`
    );
  }
}

// complete({ prompt, config, fetchImpl?, timeoutMs? }) → Promise<string>
// timeoutMs：0 表示不限制超时；其余必须是 0..MAX_TIMEOUT_MS 的整数（毫秒）。
export async function complete({ prompt, config, fetchImpl = globalThis.fetch, timeoutMs = 30000 } = {}) {
  if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('prompt 不能为空');
  if (typeof timeoutMs !== 'number' || !Number.isInteger(timeoutMs) || timeoutMs < 0 || timeoutMs > MAX_TIMEOUT_MS) {
    throw new Error(`timeoutMs 必须是 0..${MAX_TIMEOUT_MS} 的整数（0 表示不限制）`);
  }
  assertModelConfig(config);
  if (typeof fetchImpl !== 'function') throw new Error('缺少 fetch 实现：请传入 fetchImpl 或在支持 fetch 的环境运行');

  const url = String(config.baseUrl).replace(/\/+$/, '') + '/chat/completions';
  const signal =
    timeoutMs > 0 && typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(timeoutMs)
      : undefined;

  let res;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        messages: [{ role: 'user', content: prompt }],
      }),
      signal,
    });
  } catch (err) {
    throw new Error(`模型请求失败：${err?.message ?? err}`);
  }

  if (!res?.ok) {
    // 不把服务端响应正文拼进异常：网关错误可能回显 prompt、请求头或诊断信息。
    throw new Error(`模型调用失败：HTTP ${res?.status ?? '未知'}`);
  }

  let data;
  try {
    data = await res.json();
  } catch (err) {
    throw new Error(`模型返回不是 JSON：${err?.message ?? err}`);
  }
  const text = data?.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) throw new Error('模型返回里没有文本 content');
  return text;
}
