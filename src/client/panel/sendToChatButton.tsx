import { useEffect, useRef, useState, type MouseEvent } from 'react';
import type { Context as ClientContext } from '@deepseek-ai/cordis';
import type { IssueDto } from '../api.js';
import { JiraTooltip } from '../ui/primitives.js';
import { appendPromptToActiveChat } from './composerBridge.js';
import { buildIssueChatPrompt } from './issuePrompt.js';

export interface SendToChatButtonProps {
  readonly ctx: ClientContext;
  readonly issue: IssueDto;
  readonly detail?: boolean;
  readonly commentCount?: number;
  readonly connectionName?: string;
  readonly size?: 'sm' | 'md';
  readonly side?: 'top' | 'bottom';
}

const FEEDBACK_MS = 1500;

/** Four-point Sparkles icon; 14x14 linear stroke, zero external icon library. */
function SparklesIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 3l1.85 5.15L19 10l-5.15 1.85L12 17l-1.85-5.15L5 10l5.15-1.85L12 3z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M19 16l.6 1.4L21 18l-1.4.6L19 20l-.6-1.4L17 18l1.4-.6L19 16z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M20 6L9 17l-5-5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Zero-loading, read-only entry that appends a redacted compact Issue context
 * to the active DSH chat composer (never sends a message or writes to Jira).
 */
export function SendToChatButton(props: SendToChatButtonProps) {
  const {
    ctx,
    issue,
    detail = false,
    commentCount = 0,
    connectionName,
    size = 'md',
    side = 'top',
  } = props;
  const [feedback, setFeedback] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    };
  }, []);

  const handleClick = (event: MouseEvent<HTMLButtonElement>): void => {
    event.stopPropagation();
    const prompt = buildIssueChatPrompt({ issue, detail, commentCount, connectionName });
    void appendPromptToActiveChat(ctx, prompt.text, prompt.redactedCount).then((result) => {
      const redactedNote =
        result.redactedCount > 0 ? `（已脱敏 ${result.redactedCount} 处）` : '';
      const next =
        result.mode === 'composer'
          ? `已添加到当前会话${redactedNote}`
          : result.mode === 'clipboard'
            ? `已复制至剪贴板，请粘贴到会话${redactedNote}`
            : '添加失败，请手动复制 Issue 信息';
      if (result.mode !== 'failed') setDone(true);
      setFeedback(next);
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        setDone(false);
        setFeedback(null);
      }, FEEDBACK_MS);
    });
  };

  const className = [
    'jira_iconBtn',
    size === 'sm' ? 'jira_iconBtnSm' : '',
    done ? 'jira_sendToChatOk' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <JiraTooltip
      content={feedback ?? '添加到当前会话'}
      side={side}
      keepOnClick={feedback !== null}
    >
      <button
        type="button"
        className={className}
        data-dsh-jira-panel-send-to-chat=""
        aria-label="添加到当前会话"
        onClick={handleClick}
      >
        {done ? <CheckIcon /> : <SparklesIcon />}
      </button>
    </JiraTooltip>
  );
}
