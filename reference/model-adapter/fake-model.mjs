// Copyright 2026 xingfu-xiyue
// SPDX-License-Identifier: Apache-2.0

// reference/model-adapter/fake-model.mjs
// 测试 / 演示用的不联网 fetch 假实现；不要在生产环境使用它调用真实模型。

export function createFakeFetch({ reply = '候选结果', status = 200, calls = [] } = {}) {
  return async function fakeFetch(url, init = {}) {
    let body = null;
    try {
      body = init.body ? JSON.parse(init.body) : null;
    } catch {
      body = null;
    }
    const safeHeaders = {};
    for (const [key, value] of Object.entries(init.headers ?? {})) {
      safeHeaders[key] = /^authorization$/i.test(key) ? '[masked]' : value;
    }
    calls.push({ url, method: init.method ?? 'GET', headers: safeHeaders, body });

    const ok = status >= 200 && status < 300;
    return {
      ok,
      status,
      async json() {
        if (!ok) throw new Error('error response is not JSON');
        return { choices: [{ message: { content: reply } }] };
      },
      async text() {
        return ok ? '' : String(reply);
      },
    };
  };
}
