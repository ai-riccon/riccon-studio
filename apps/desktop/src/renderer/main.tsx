// AntD 5 对 React 19 的官方过渡补丁，必须位于入口首行（research R3）
import '@ant-design/v5-patch-for-react-19'
import { ConfigProvider } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { createRicconTheme } from './theme/theme'
import './theme/tokens.css'
import './styles.css'

const container = document.getElementById('root')
if (!container) {
  throw new Error('renderer root element #root not found')
}

// 002 主题基座：暖纸 tokens（tokens.css）+ AntD token 映射（createRicconTheme）
ReactDOM.createRoot(container).render(
  <React.StrictMode>
    <ConfigProvider locale={zhCN} theme={createRicconTheme()}>
      <App />
    </ConfigProvider>
  </React.StrictMode>
)
