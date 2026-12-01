import { describe, expect, it, vi } from 'vitest'
import { ABOUT_MENU_ITEM_ID, buildAppMenuTemplate, findMenuItemById } from '../app-menu'

describe('application menu template (T036 / FR-001)', () => {
  it('contains File/Edit/View/Window and an About entry', () => {
    const template = buildAppMenuTemplate({ onAbout: () => undefined })
    expect(template.map((item) => item.label)).toEqual(['文件', '编辑', '视图', '窗口', '关于'])
    const about = findMenuItemById(template, ABOUT_MENU_ITEM_ID)
    expect(about).not.toBeNull()
    expect(about?.label).toContain('关于')
  })

  it('invokes onAbout when the about menu item is clicked', () => {
    const onAbout = vi.fn()
    const template = buildAppMenuTemplate({ onAbout })
    const about = findMenuItemById(template, ABOUT_MENU_ITEM_ID)
    const click = about?.click as (() => void) | undefined
    expect(click).toBeTypeOf('function')
    click?.()
    expect(onAbout).toHaveBeenCalledTimes(1)
  })

  it('returns null for unknown ids and includes standard roles', () => {
    const template = buildAppMenuTemplate({ onAbout: () => undefined })
    expect(findMenuItemById(template, 'missing')).toBeNull()
    const edit = template.find((item) => item.label === '编辑')
    const roles = Array.isArray(edit?.submenu)
      ? edit.submenu.map((entry) => ('role' in entry ? entry.role : undefined))
      : []
    expect(roles).toContain('copy')
    expect(roles).toContain('paste')
  })
})
