import { fileURLToPath } from 'node:url'
import { checkPluginTexts, folderProblems, validatePlugin } from '@shadestack/plugin-sdk/testing'
import { describe, expect, it } from 'vitest'
import guest from '../testing/example-guest/plugin.ts'
import example from '../plugin.ts'

const folder = fileURLToPath(new URL('..', import.meta.url))

describe('the example manifest', () => {
  it('passes the loader checks, as its test companion does', () => {
    expect(() => validatePlugin(example)).not.toThrow()
    expect(() => validatePlugin(guest)).not.toThrow()
    expect(folderProblems(example, folder)).toEqual([])
  })

  it('has its texts in English and Dutch', () => {
    expect(checkPluginTexts(example, folder)).toEqual([])
  })
})
