import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { normalizePlan, parseAssistantResponse, requestsModelEdit } from '../src/lib/ai-plan.js';

const report = {
  links: [{ name: 'link_1', mass: 1.1 }],
  joints: [{ name: 'joint_2', type: 'revolute', limit: { lower: -1, upper: 1 } }],
};

test('an ordinary reply stays in the shared conversation without a plan', () => {
  const response = parseAssistantResponse(JSON.stringify({ reply: '一个旋转关节。', plan: null }), report);
  assert.deepEqual(response, { text: '一个旋转关节。' });
  assert.deepEqual(parseAssistantResponse('普通文本答复', report), { text: '普通文本答复' });
});

test('the same response format can return a normalized plan', () => {
  const response = parseAssistantResponse(JSON.stringify({
    reply: '请核对差异。',
    plan: { links: [{ name: 'LINK_1', mass: '1.5' }], joints: [{ name: 'joint_2', upper: 0 }] },
  }), report);
  assert.deepEqual(response.plan, {
    links: [{ name: 'link_1', mass: 1.5 }],
    joints: [{ name: 'joint_2', upper: 0 }],
  });
});

test('empty limits are omitted and repeated joint rows merge into one comparison', () => {
  assert.deepEqual(normalizePlan({
    joints: [
      { name: 'joint_2', lower: null, upper: '' },
      { name: 'joint_2', lower: -0.5 },
      { name: 'JOINT_2', upper: 0.5 },
    ],
  }, report), { links: [], joints: [{ name: 'joint_2', lower: -0.5, upper: 0.5 }] });
});

test('a plan targeting an unknown object stays out of the preview', () => {
  const response = parseAssistantResponse(JSON.stringify({
    reply: '请核对差异。',
    plan: { links: [{ name: 'another_model', mass: 0.8 }] },
  }), report);
  assert.ok(!response.plan);
  assert.match(response.text, /没有匹配/);
});

test('a direct edit is distinguished from a question about editing', () => {
  assert.equal(requestsModelEdit('把 link_1 的质量改为 1.5 kg'), true);
  assert.equal(requestsModelEdit('请生成修改计划'), true);
  assert.equal(requestsModelEdit('如何把 link_1 的质量改成 1.5 kg？'), false);
  assert.equal(requestsModelEdit('这个关节的 limit 是多少？'), false);
});
