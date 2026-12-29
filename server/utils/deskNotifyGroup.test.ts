import { describe, expect, it } from 'vitest'
import { resolveDeskNotifyGroupIds } from './deskNotifyGroup'

describe('resolveDeskNotifyGroupIds', () => {
  it('appends the current booking id (last hour of multi-hour create)', () => {
    expect(resolveDeskNotifyGroupIds(['a', 'b'], 'c')).toEqual(['a', 'b', 'c'])
    expect(resolveDeskNotifyGroupIds(undefined, 'only')).toEqual(['only'])
  })

  it('dedupes ids', () => {
    expect(resolveDeskNotifyGroupIds(['a', 'a'], 'a')).toEqual(['a'])
  })
})