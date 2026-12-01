import { useCallback, useEffect, useRef, useState } from 'react'
import { isRError, type EngineRuntimeState, type RError } from '@riccon/shared'

/**
 * 引擎状态订阅封装（T014）：初始快照 + engine:stateChanged 增量 + 手动重启。
 * 仅经 window.riccon（preload 白名单桥）访问 main（NFR-002）。
 */

export interface UseEngineResult {
  state: EngineRuntimeState | null
  loading: boolean
  error: RError | null
  restarting: boolean
  restart: () => Promise<void>
}

export function useEngine(): UseEngineResult {
  const [state, setState] = useState<EngineRuntimeState | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<RError | null>(null)
  const [restarting, setRestarting] = useState(false)
  const activeRef = useRef(true)

  useEffect(() => {
    activeRef.current = true
    const unsubscribe = window.riccon.onEngineStateChanged((next) => {
      if (!activeRef.current) {
        return
      }
      setState(next)
      setError(next.error !== undefined ? { ...next.error } : null)
      setLoading(false)
    })

    void window.riccon.engine
      .getState()
      .then((result) => {
        if (!activeRef.current) {
          return
        }
        if (isRError(result)) {
          setError(result)
        } else {
          setState(result)
          setError(result.error !== undefined ? { ...result.error } : null)
        }
        setLoading(false)
      })
      .catch(() => {
        if (activeRef.current) {
          setError({ code: 'INTERNAL', message: '无法获取引擎状态' })
          setLoading(false)
        }
      })

    return () => {
      activeRef.current = false
      unsubscribe()
    }
  }, [])

  const restart = useCallback(async () => {
    setRestarting(true)
    try {
      const result = await window.riccon.engine.restart()
      if (isRError(result)) {
        setError(result)
      } else {
        setState(result)
        setError(result.error !== undefined ? { ...result.error } : null)
      }
    } catch {
      setError({ code: 'INTERNAL', message: '重启引擎失败' })
    } finally {
      setRestarting(false)
    }
  }, [])

  return { state, loading, error, restarting, restart }
}
