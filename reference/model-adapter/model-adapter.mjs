// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// reference/model-adapter/model-adapter.mjs
// 模型适配层（占位示例）：
// - 不内置密钥、不绑定厂商、不保存默认模型；
// - 使用者自己在环境变量里配置 API（见下）；
// - 只演示 OpenAI 兼容的 chat/completions 请求形状；别的 API 请按同一签名自行适配；
// - 模型输出只是文本/候选，不写书或胶囊——是否入栈由主窗 / 人决定。
// 错误口径（都只返回文本错误，绝不写入记忆）：
//   模型未配置 / 模型请求超时 / 模型请求失败（网络）/ 模型调用失败：HTTP 429（限流）
//   / 模型返回不是 JSON / 模型输出被截断（finish_reason=length）/ 模型返回里没有文本 content（空响应）
// 报错不包含 API key，也不拼接服务端响应正文。

export const MODEL_ENV = {
  baseUrl: 'MEMORY_MODEL_BASE_URL',
  apiKey: 'MEMORY_MODEL_API_KEY',
  model: 'MEMORY_MODEL_ID',
};

const clean = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const MAX_TIMEOUT_MS = 2147483647; // Node.js 定时器安全上限（2^31-1）

function redact(text, config) {
  let out = String(text ?? '');
  const key = clean(config?.apiKey);
  if (key) {
    for (const variant of new Set([key, encodeURIComponent(key)])) {
      out = out.split(variant).join('[masked]');
    }
  }
  return out;
}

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
    if (err?.name === 'TimeoutError' || (signal?.aborted && err?.name === 'AbortError')) {
      throw new Error(
        `模型请求超时（timeoutMs=${timeoutMs}）；请调大 timeoutMs 或检查网络与模型服务（模型调用失败，未写入记忆）`
      );
    }
    throw new Error(`模型请求失败：${redact(err?.message ?? err, config)}；请检查网络与 baseUrl（未写入记忆）`);
  }

  if (!res?.ok) {
    // 不把服务端响应正文拼进异常：网关错误可能回显 prompt、请求头或诊断信息。
    const status = res?.status ?? '未知';
    if (status === 429) {
      throw new Error('模型调用失败：HTTP 429（被限流或配额不足，可稍后重试；未写入记忆）');
    }
    throw new Error(`模型调用失败：HTTP ${status}；请检查配置、配额与服务状态（未写入记忆）`);
  }

  let data;
  try {
    data = await res.json();
  } catch {
    throw new Error(
      '模型返回不是 JSON；请检查 baseUrl 是否指向兼容 /chat/completions 的接口（未写入记忆）'
    );
  }
  const choice = data?.choices?.[0];
  if (choice?.finish_reason === 'length') {
    throw new Error('模型输出被截断（finish_reason=length）；请缩短 prompt 或调大输出上限，截断结果不当作完整候选（未写入记忆）');
  }
  const text = choice?.message?.content;
  if (typeof text !== 'string' || !text.trim()) {
    throw new Error('模型返回里没有文本 content（空响应）；请检查模型或稍后重试（未写入记忆）');
  }
  return text;
}
