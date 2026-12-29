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
