import assert from 'node:assert'
import { test } from 'node:test'

import { sanitizeOutboundSegments } from '../../lib/chat/onebot/clientSegmentGuard.js'

/**
 * 回归测试：issue #10 —— 前端可伪造回复元数据并经 OneBot 出站转发。
 *
 * 前端提交的是整条 content 数组，服务端必须把它收敛成 OneBot 认可的段，
 * 否则伪造的 `reply` 段、或 file 指向任意内网地址的 `image` 段都会原样下发。
 * 收敛逻辑本身放在 clientSegmentGuard.js，这里直接测它。
 */

test('drops a forged reply segment submitted by the client', () => {
  const segments = sanitizeOutboundSegments([
    { type: 'text', data: { text: 'hello' } },
    { type: 'reply', data: { id: 'never-existing-e2e-583' } },
  ])

  assert.deepEqual(segments, [{ type: 'text', data: { text: 'hello' } }])
})

test('drops prompt_hint segments the backend has no semantics for', () => {
  const segments = sanitizeOutboundSegments([
    { type: 'text', data: { text: 'hi' } },
    {
      type: 'prompt_hint',
      data: { subtype: 'reply', prompt: '[引用消息]\nEXISTING MESSAGE BODY\n' },
    },
  ])

  assert.deepEqual(segments, [{ type: 'text', data: { text: 'hi' } }])
})

test('drops image segments whose file points at an internal host with a non-http scheme', () => {
  const segments = sanitizeOutboundSegments([
    { type: 'text', data: { text: 'look' } },
    { type: 'image', data: { file: 'gopher://127.0.0.1:6379/_FLUSHALL' } },
  ])

  assert.deepEqual(segments, [{ type: 'text', data: { text: 'look' } }])
})

test('keeps ordinary text and at segments untouched', () => {
  const input = [
    { type: 'at', data: { qq: '123456' } },
    { type: 'text', data: { text: ' hello' } },
  ]

  assert.deepEqual(sanitizeOutboundSegments(input), input)
})

test('keeps http(s) media sources', () => {
  const input = [
    { type: 'image', data: { file: 'https://cdn.example.com/a.png' } },
    { type: 'image', data: { file: 'base64://AAAA' } },
  ]

  assert.deepEqual(sanitizeOutboundSegments(input), input)
})

test('returns an empty list when no segment is valid', () => {
  assert.deepEqual(
    sanitizeOutboundSegments([{ type: 'reply', data: { id: 'x' } }]),
    [],
  )
})

test('tolerates non-array input', () => {
  assert.deepEqual(sanitizeOutboundSegments(null), [])
  assert.deepEqual(sanitizeOutboundSegments({ type: 'text' }), [])
})
