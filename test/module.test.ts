import { fileURLToPath } from 'node:url'
import { checkModuleTexts, folderProblems, validateModule } from '@shadestack/module-sdk/testing'
import { describe, expect, it } from 'vitest'
import guest from '../testing/example-guest/module.ts'
import example from '../module.ts'

const folder = fileURLToPath(new URL('..', import.meta.url))

describe('the example manifest', () => {
  it('passes the loader checks, as its test companion does', () => {
    expect(() => validateModule(example)).not.toThrow()
    expect(() => validateModule(guest)).not.toThrow()
    expect(folderProblems(example, folder)).toEqual([])
  })

  it('has its texts in English and Dutch', () => {
    expect(checkModuleTexts(example, folder)).toEqual([])
  })
})
