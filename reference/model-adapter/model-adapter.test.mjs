// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MODEL_ENV,
  loadModelConfig,
  missingModelConfig,
  assertModelConfig,
  complete,
} from './model-adapter.mjs';
import { createFakeFetch } from './fake-model.mjs';

const config = {
  baseUrl: 'https://api.example.test/v1/',
  apiKey: 'test-key-placeholder',
  model: 'test-model',
};

test('空环境：没有配置，不自动猜默认模型', () => {
  const c = loadModelConfig({});
  assert.deepEqual(c, { baseUrl: null, apiKey: null, model: null });
  assert.deepEqual(missingModelConfig(c), [
    MODEL_ENV.baseUrl,
    MODEL_ENV.apiKey,
    MODEL_ENV.model,
  ]);
  assert.throws(() => assertModelConfig(c), /模型未配置/);
});

test('loadModelConfig 读取并去掉首尾空白', () => {
  const c = loadModelConfig({
    [MODEL_ENV.baseUrl]: ' https://api.example.test/v1 ',
    [MODEL_ENV.apiKey]: ' key ',
    [MODEL_ENV.model]: ' model ',
  });
  assert.deepEqual(c, {
    baseUrl: 'https://api.example.test/v1',
    apiKey: 'key',
    model: 'model',
  });
});

test('complete 发出去的请求形状正确并返回文本', async () => {
  const calls = [];
  const fakeFetch = createFakeFetch({ reply: '候选A', calls });
  const out = await complete({ prompt: '请提取候选记忆', config, fetchImpl: fakeFetch });
  assert.equal(out, '候选A');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.example.test/v1/chat/completions');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].headers.authorization, '[masked]');
  assert.deepEqual(calls[0].body, {
    model: 'test-model',
    messages: [{ role: 'user', content: '请提取候选记忆' }],
  });
});

test('请求头确实带 Bearer 密钥（用不记录的 fetch 捕获）', async () => {
  let seenAuth = null;
  const captureFetch = async (url, init) => {
    seenAuth = init.headers.authorization;
    return { ok: true, status: 200, async json() { return { choices: [{ message: { content: 'ok' } }] }; } };
  };
  const out = await complete({ prompt: 'hi', config, fetchImpl: captureFetch });
  assert.equal(out, 'ok');
  assert.equal(seenAuth, 'Bearer test-key-placeholder');
});

test('complete 拒绝空 prompt', async () => {
  await assert.rejects(() => complete({ prompt: '  ', config, fetchImpl: createFakeFetch() }), /prompt 不能为空/);
});

test('HTTP 错误如实报状态码', async () => {
  const fakeFetch = createFakeFetch({ status: 401, reply: 'unauthorized test-key-placeholder 请提取候选记忆' });
  await assert.rejects(
    () => complete({ prompt: '请提取候选记忆', config, fetchImpl: fakeFetch }),
    (err) => {
      assert.match(err.message, /模型调用失败：HTTP 401/);
      assert.doesNotMatch(err.message, /test-key-placeholder/);
      assert.doesNotMatch(err.message, /请提取候选记忆/);
      return true;
    }
  );
});

test('返回里没有文本 content 时报错', async () => {
  const emptyFetch = async () => ({
    ok: true,
    status: 200,
    async json() { return { choices: [{ message: { content: '' } }] }; },
  });
  await assert.rejects(() => complete({ prompt: 'hi', config, fetchImpl: emptyFetch }), /没有文本 content/);
});

test('complete 校验 timeoutMs：只接受 0..2147483647 的整数，非法值不发请求', async () => {
  let calls = 0;
  const countingFetch = async () => {
    calls++;
    return { ok: true, status: 200, async json() { return { choices: [{ message: { content: 'ok' } }] }; } };
  };
  for (const bad of [NaN, Infinity, -1, 1.5, '1000', null, 2147483648, 4294967296]) {
    await assert.rejects(
      () => complete({ prompt: 'hi', config, fetchImpl: countingFetch, timeoutMs: bad }),
      /timeoutMs 必须是 0\.\.2147483647 的整数/
    );
  }
  assert.equal(calls, 0);
});

test('complete：timeoutMs=0 表示不限制超时，不传 AbortSignal', async () => {
  let seenSignal = 'unset';
  const captureFetch = async (url, init) => {
    seenSignal = init.signal;
    return { ok: true, status: 200, async json() { return { choices: [{ message: { content: 'ok' } }] }; } };
  };
  const out = await complete({ prompt: 'hi', config, fetchImpl: captureFetch, timeoutMs: 0 });
  assert.equal(out, 'ok');
  assert.equal(seenSignal, undefined);
});

test('complete：正整数 timeoutMs 会带 AbortSignal，到点中断请求', async () => {
  let seenSignal = null;
  let aborted = false;
  const hangFetch = (url, init) => {
    seenSignal = init.signal;
    return new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => { aborted = true; reject(init.signal.reason); });
    });
  };
  await assert.rejects(
    () => complete({ prompt: 'hi', config, fetchImpl: hangFetch, timeoutMs: 10 }),
    /模型请求失败/
  );
  assert.ok(seenSignal instanceof AbortSignal);
  assert.equal(aborted, true);
});
