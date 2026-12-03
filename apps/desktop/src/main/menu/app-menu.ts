import type { MenuItemConstructorOptions } from 'electron'

/**
 * 应用基础菜单（T036 / FR-001；004 T008；005 T043）：
 * 文件 / 编辑 / 视图 / 窗口 / 设置 / 关于（设置 → app:navigateSettings；关于 → 关于页签；
 * 视图 → 「打开工作区文件」CmdOrCtrl+Shift+E 通知 renderer 切换文件视图）。
 * 纯模板构建（不 import electron），主进程用 Menu.buildFromTemplate 安装；便于菜单结构单测。
 */

export const ABOUT_MENU_ITEM_ID = 'app-menu-about'
export const SETTINGS_MENU_ITEM_ID = 'app-menu-settings'
export const FILES_MENU_ITEM_ID = 'app-menu-open-files'
export const FILES_MENU_ACCELERATOR = 'CmdOrCtrl+Shift+E'

export interface AppMenuActions {
  onAbout: () => void
  /** 005 T043：打开统一设置模态（无快捷键）。 */
  onSettings: () => void
  /** 004：切换到「工作区文件」视图（app:navigateFiles）。 */
  onOpenFiles?: () => void
}

export function buildAppMenuTemplate(actions: AppMenuActions): MenuItemConstructorOptions[] {
  return [
    {
      label: '文件',
      submenu: [{ role: 'quit', label: '退出' }]
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' }
      ]
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload', label: '重新加载' },
        { role: 'toggleDevTools', label: '开发者工具' },
        { type: 'separator' },
        {
          id: FILES_MENU_ITEM_ID,
          label: '打开工作区文件',
          accelerator: FILES_MENU_ACCELERATOR,
          click: () => {
            actions.onOpenFiles?.()
          }
        },
        { type: 'separator' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏' }
      ]
    },
    {
      label: '窗口',
      submenu: [{ role: 'minimize', label: '最小化' }, { role: 'close', label: '关闭' }]
    },
    {
      label: '设置',
      submenu: [
        {
          id: SETTINGS_MENU_ITEM_ID,
          label: '打开设置…',
          click: () => {
            actions.onSettings()
          }
        }
      ]
    },
    {
      label: '关于',
      submenu: [
        {
          id: ABOUT_MENU_ITEM_ID,
          label: '关于 Riccon Studio',
          click: () => {
            actions.onAbout()
          }
        }
      ]
    }
  ]
}

/** 模板中查找指定 id 的菜单项（用于测试/安装后定位）。 */
export function findMenuItemById(
  template: MenuItemConstructorOptions[],
  id: string
): MenuItemConstructorOptions | null {
  for (const item of template) {
    if (item.id === id) {
      return item
    }
    if (Array.isArray(item.submenu)) {
      const found = findMenuItemById(item.submenu, id)
      if (found !== null) {
        return found
      }
    }
  }
  return null
}
