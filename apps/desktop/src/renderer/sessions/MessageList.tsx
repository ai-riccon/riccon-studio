import { useVirtualizer } from '@tanstack/react-virtual'
import { Empty, Spin } from 'antd'
import React, { useLayoutEffect, useRef } from 'react'
import type { MessageView } from '@riccon/shared'
import MessageItem from './MessageItem'

/**
 * 消息列表与虚拟滚动（T021，research R4）：
 * - 首屏最新一页反转升序展示；向上滚动（阈值 120px）触发加载更早一页
 * - 加载更早时保持可视锚点（scrollTop += 高度增量）；贴底时跟随追加；离底不抢滚动
 * - Node/SSR（无 window）或 virtualize=false 时降级为全量列表（供结构测试）
 */

export interface MessageListProps {
  messages: MessageView[]
  hasMore: boolean
  loading: boolean
  loadingOlder: boolean
  onLoadOlder: () => void
  virtualize?: boolean
}

function EmptyList(): React.JSX.Element {
  return (
    <div className="ric-messages__empty">
      <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="尚无消息" />
    </div>
  )
}

function PlainMessageList(props: MessageListProps): React.JSX.Element {
  return (
    <div className="ric-messages" data-testid="message-list">
      {props.loading && props.messages.length === 0 ? (
        <div className="ric-messages__loading">
          <Spin size="small" />
        </div>
      ) : props.messages.length === 0 ? (
        <EmptyList />
      ) : (
        <div className="ric-messages__plain">
          {props.messages.map((message) => (
            <MessageItem key={message.id} message={message} />
          ))}
        </div>
      )}
      {props.loadingOlder ? <div className="ric-messages__older">加载更早消息…</div> : null}
    </div>
  )
}

interface ScrollContainer {
  scrollTop: number
  scrollHeight: number
  clientHeight: number
}

function VirtualMessageList(props: MessageListProps): React.JSX.Element {
  const parentRef = useRef<HTMLDivElement | null>(null)
  const nearBottomRef = useRef(true)
  const previousFirstRef = useRef<string | undefined>(undefined)
  const previousTotalRef = useRef(0)

  const virtualizer = useVirtualizer({
    count: props.messages.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 96,
    overscan: 8,
    getItemKey: (index) => props.messages[index]?.id ?? index
  })

  useLayoutEffect(() => {
    const element = parentRef.current as unknown as ScrollContainer | null
    if (element === null) {
      return
    }
    const totalSize = virtualizer.getTotalSize()
    const firstID = props.messages[0]?.id
    const oldFirst = previousFirstRef.current
    const prepended =
      oldFirst !== undefined &&
      firstID !== oldFirst &&
      props.messages.some((message) => message.id === oldFirst)
    if (prepended) {
      // 锚点保持：更早消息插入后补偿高度差，使用户当前看到的内容不跳动
      element.scrollTop += totalSize - previousTotalRef.current
    } else if (nearBottomRef.current && props.messages.length > 0) {
      virtualizer.scrollToIndex(props.messages.length - 1, { align: 'end' })
    }
    previousFirstRef.current = firstID
    previousTotalRef.current = totalSize
  }, [props.messages, virtualizer])

  const handleScroll = (): void => {
    const element = parentRef.current as unknown as ScrollContainer | null
    if (element === null) {
      return
    }
    nearBottomRef.current =
      element.scrollHeight - element.scrollTop - element.clientHeight < 80
    if (
      element.scrollTop < 120 &&
      props.hasMore &&
      !props.loading &&
      !props.loadingOlder
    ) {
      props.onLoadOlder()
    }
  }

  if (props.loading && props.messages.length === 0) {
    return (
      <div className="ric-messages" data-testid="message-list">
        <div className="ric-messages__loading">
          <Spin size="small" />
        </div>
      </div>
    )
  }

  if (props.messages.length === 0) {
    return (
      <div className="ric-messages" data-testid="message-list">
        <EmptyList />
      </div>
    )
  }

  return (
    <div
      ref={parentRef}
      className="ric-messages"
      data-testid="message-list"
      onScroll={handleScroll}
    >
      {props.loadingOlder ? <div className="ric-messages__older">加载更早消息…</div> : null}
      <div
        className="ric-messages__inner"
        style={{ height: virtualizer.getTotalSize(), position: 'relative' }}
      >
        {virtualizer.getVirtualItems().map((virtualItem) => {
          const message = props.messages[virtualItem.index]
          if (message === undefined) {
            return null
          }
          return (
            <div
              key={virtualItem.key}
              ref={virtualizer.measureElement}
              data-index={virtualItem.index}
              data-message-id={message.id}
              className="ric-messages__row"
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                transform: `translateY(${virtualItem.start}px)`
              }}
            >
              <MessageItem message={message} />
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default function MessageList(props: MessageListProps): React.JSX.Element {
  const hasWindow = (globalThis as { window?: unknown }).window !== undefined
  if (props.virtualize === false || !hasWindow) {
    return <PlainMessageList {...props} />
  }
  return <VirtualMessageList {...props} />
}
