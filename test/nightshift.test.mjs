import assert from 'node:assert/strict'
import test from 'node:test'
import { colors, theme } from '../dist/tui-view.js'

test('terminal colors follow dark-light-dark theme switches', () => {
  theme('dark')
  const dark = colors()
  assert.deepEqual(dark, {
    muted: '\x1b[38;2;128;128;128m',
    blue: '\x1b[38;2;92;156;245m',
    white: '\x1b[38;2;238;238;238m',
  })

  theme('light')
  assert.deepEqual(colors(), {
    muted: '\x1b[38;2;138;138;138m',
    blue: '\x1b[38;2;123;91;182m',
    white: '\x1b[38;2;26;26;26m',
  })

  theme('dark')
  assert.deepEqual(colors(), dark)
})
