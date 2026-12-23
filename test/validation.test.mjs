import assert from 'node:assert/strict'
import { test } from 'node:test'
import { settings } from '../dist/state.js'

test('settings reject blank check commands, including in mixed arrays', () => {
  for (const checks of [[''], [' \t\r\n'], ['\u00a0'], ['node --test', ''], [' \t', 'node --test']]) {
    assert.equal(settings.safeParse({ checks }).success, false, JSON.stringify(checks))
  }
})

test('settings leave the check list empty for discovery', () => {
  assert.deepEqual(settings.parse({}).checks, [])
  assert.deepEqual(settings.parse({ checks: [] }).checks, [])
})

test('settings preserve valid check commands byte for byte', () => {
  const checks = ['node --test', '\n  node --test\n\tnode --version  \r\n']
  assert.deepEqual(settings.parse({ checks }).checks, checks)
})
