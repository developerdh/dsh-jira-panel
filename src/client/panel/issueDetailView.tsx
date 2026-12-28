import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Context as ClientContext } from '@deepseek-ai/cordis';
import type {
  CommentDto,
  IssueDto,
  IssueFieldValueDto,
  StatusDto,
} from '../api.js';
import {
  formatDateTime,
  issueTypeBadgeClass,
  priorityBadgeClass,
  statusBadgeClass,
} from '../formatters.js';
import {
  CopyIconButton,
  copyToClipboard,
  JiraPanelLoadingOverlay,
  JiraTooltip,
} from '../ui/primitives.js';
import {
  formatUnknownFieldValue,
  isSafeHttpUrl,
  renderJiraWikiToSafeHtml,
} from '../wikiRenderer.js';
import { SendToChatButton } from './sendToChatButton.js';

const LONG_TEXT_THRESHOLD = 300;
const WIDE_FIELD_CHAR_THRESHOLD = 36;
const TEXT_SCHEMA_TYPES = new Set(['string', 'text', 'wiki']);

export function statusDotClass(category: StatusDto['statusCategory']): string {
  switch (category) {
    case 'TODO':
      return 'jira_statusDot jira_statusTodo';
    case 'IN_PROGRESS':
      return 'jira_statusDot jira_statusInProgress';
    case 'DONE':
      return 'jira_statusDot jira_statusDone';
    default:
      return 'jira_statusDot jira_statusUnknown';
  }
}

export function buildIssueBrowseUrl(baseUrl: string | undefined, key: string): string | null {
  if (!baseUrl) return null;
  const normalized = baseUrl.replace(/\/+$/, '');
  const url = `${normalized}/browse/${encodeURIComponent(key)}`;
  return isSafeHttpUrl(url) ? url : null;
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function isWideFieldValue(field: IssueFieldValueDto): boolean {
  const val = field.value;
  if (field.id === 'environment' || field.id === 'issuelinks') return true;
  if (typeof val === 'string') {
    return val.includes('\n') || val.length > WIDE_FIELD_CHAR_THRESHOLD;
  }
  if (Array.isArray(val) && val.length > 2) return true;
  return false;
}

function DetailFoldSection(props: {
  title: string;
  summary?: string;
  defaultOpen?: boolean;
  dataAttr?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(props.defaultOpen !== false);
  return (
    <section
      className="jira_detailFold"
      data-open={open || undefined}
      {...(props.dataAttr ? { [props.dataAttr]: '' } : {})}
    >
      <div className="jira_detailFoldHead">
        <button
          type="button"
          className="jira_detailFoldToggle"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          <span className="jira_twist" aria-hidden="true">
            {open ? '▾' : '▸'}
          </span>
          <span className="jira_detailFoldTitle">{props.title}</span>
          {props.summary && <span className="jira_foldMeta">{props.summary}</span>}
        </button>
      </div>
      {open && <div className="jira_detailFoldBody">{props.children}</div>}
    </section>
  );
}

function CollapsibleFieldValue(props: {
  field: IssueFieldValueDto;
  attachments?: IssueDto['attachments'];
}) {
  const { field, attachments } = props;
  const [expanded, setExpanded] = useState(false);

  const val = field.value;
  if (val === null || val === undefined || val === '') {
    return <span className="jira_muted">—</span>;
  }

  if (typeof val === 'string') {
    if (field.schemaType === 'datetime' || field.schemaType === 'date') {
      return <span>{formatDateTime(val)}</span>;
    }
    const isLong = val.length > LONG_TEXT_THRESHOLD;
    const shown = isLong && !expanded ? `${val.slice(0, LONG_TEXT_THRESHOLD)}…` : val;
    const html =
      TEXT_SCHEMA_TYPES.has(field.schemaType ?? 'string') || field.id === 'environment'
        ? renderJiraWikiToSafeHtml(shown, attachments)
        : null;

    return (
      <div className="jira_fieldValWrap">
        {html !== null ? (
          <div className="jira_wiki" dangerouslySetInnerHTML={{ __html: html }} />
        ) : (
          <span className="jira_wrapText">{shown}</span>
        )}
        {isLong && (
          <button
            type="button"
            className="jira_linkBtn"
            onClick={() => setExpanded((e) => !e)}
          >
            {expanded ? '收起' : '展开全部'}
          </button>
        )}
      </div>
    );
  }

  if (Array.isArray(val)) {
    if (val.length === 0) return <span className="jira_muted">—</span>;
    const text = val
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          if (obj.key && obj.summary) {
            return `${String(obj.type ?? '')} ${String(obj.key)} ${String(obj.summary)}`.trim();
          }
          if (obj.name) {
            return obj.state ? `${String(obj.name)} (${String(obj.state)})` : String(obj.name);
          }
          if (obj.value) return String(obj.value);
        }
        return formatUnknownFieldValue(item, 120);
      })
      .join(', ');
    return <span className="jira_wrapText">{text}</span>;
  }

  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (typeof obj.displayName === 'string') return <span>{obj.displayName}</span>;
    if (typeof obj.key === 'string' && typeof obj.summary === 'string') {
      return <span className="jira_wrapText">{`${obj.key} · ${obj.summary}`}</span>;
    }
    if (typeof obj.value === 'string') return <span className="jira_wrapText">{obj.value}</span>;
    if (typeof obj.name === 'string') return <span className="jira_wrapText">{obj.name}</span>;
  }

  return <code className="jira_codeInline jira_wrapText">{formatUnknownFieldValue(val, 400)}</code>;
}

export interface IssueDetailViewProps {
  ctx: ClientContext;
  connectionName?: string;
  issue: IssueDto;
  comments: CommentDto[];
  loading: boolean;
  error: string | null;
  baseUrl?: string;
  onBack: () => void;
  onRefresh: () => void;
}

/**
 * Strictly read-only Issue detail view (C-14):
 * - Fixed title header (back + clickable copy key + semantic badges + copy/open/refresh icons + summary)
 * - Independently scrollable body with collapsible sections and compact 2-col grids
 */
export function IssueDetailView(props: IssueDetailViewProps) {
  const { ctx, connectionName, issue, comments, loading, error, baseUrl, onBack, onRefresh } = props;
  const browseUrl = buildIssueBrowseUrl(baseUrl, issue.key);
  const attachments = issue.attachments ?? [];
  const fieldEntries = Object.values(issue.fields ?? {});
  const descriptionHtml = renderJiraWikiToSafeHtml(issue.description ?? '', attachments);

  const [keyCopied, setKeyCopied] = useState(false);
  const keyCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (keyCopyTimerRef.current !== null) clearTimeout(keyCopyTimerRef.current);
    };
  }, []);

  const handleCopyKeyInline = () => {
    void copyToClipboard(issue.key).then((ok) => {
      if (!ok) return;
      setKeyCopied(true);
      if (keyCopyTimerRef.current !== null) clearTimeout(keyCopyTimerRef.current);
      keyCopyTimerRef.current = setTimeout(() => setKeyCopied(false), 1500);
    });
  };

  const createdFmt = formatDateTime(issue.created);
  const updatedFmt = formatDateTime(issue.updated);

  return (
    <div className="jira_detail" data-dsh-jira-panel-detail="">
      {/* Fixed Title Area */}
      <div className="jira_detailStickyHead">
        <div className="jira_detailToolbar">
          <div className="jira_detailKeyRow">
            <JiraTooltip content="返回列表" side="bottom">
              <button
                type="button"
                className="jira_iconBtn"
                aria-label="返回列表"
                onClick={onBack}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M15 18l-6-6 6-6"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </JiraTooltip>

            <JiraTooltip
              content={keyCopied ? '已复制编号' : '点击复制编号'}
              side="bottom"
              keepOnClick
            >
              <button
                type="button"
                className={
                  keyCopied
                    ? 'jira_issueKeyCopyBtn jira_copyBtnOk'
                    : 'jira_issueKeyCopyBtn'
                }
                onClick={handleCopyKeyInline}
              >
                <span className="jira_issueKey">{issue.key}</span>
              </button>
            </JiraTooltip>

            <span className={statusBadgeClass(issue.status.statusCategory)}>
              {issue.status.name}
            </span>
            <span className={issueTypeBadgeClass(issue.issueType.name)}>
              {issue.issueType.name}
            </span>
            {issue.priority && (
              <span className={priorityBadgeClass(issue.priority.name)}>
                {issue.priority.name}
              </span>
            )}
          </div>

          <div className="jira_detailToolbarRight">
            <SendToChatButton
              ctx={ctx}
              connectionName={connectionName}
              issue={issue}
              detail
              commentCount={comments.length}
              side="bottom"
            />
            {browseUrl && (
              <CopyIconButton
                text={browseUrl}
                label="复制 Issue 链接"
                copiedLabel="已复制链接"
                variant="link"
                side="bottom"
              />
            )}
            {browseUrl && (
              <JiraTooltip content="在 Jira 中打开" side="bottom">
                <a
                  className="jira_iconBtn"
                  href={browseUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="在 Jira 中打开"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path
                      d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M15 3h6v6M10 14L21 3"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </a>
              </JiraTooltip>
            )}
            <JiraTooltip content={loading ? '正在刷新…' : '刷新详情'} side="bottom">
              <button
                type="button"
                className={loading ? 'jira_iconBtn jira_iconBtnBusy' : 'jira_iconBtn'}
                aria-label="刷新详情"
                disabled={loading}
                onClick={onRefresh}
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  className={loading ? 'jira_spin' : undefined}
                  aria-hidden="true"
                >
                  <path
                    d="M21 12a9 9 0 1 1-2.64-6.36L21 8"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M21 3v5h-5"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </JiraTooltip>
          </div>
        </div>

        <h2 className="jira_detailSummary">{issue.summary}</h2>
      </div>

      {/* Scrollable Content Area with panel-centered loading overlay */}
      <div className="jira_contentStage">
        <div className="jira_detailBody">
        {error && (
          <div className="jira_errorBanner">
            <span>{error}</span>
            <button type="button" className="jira_pillBtn" onClick={onRefresh}>
              重试
            </button>
          </div>
        )}

        <DetailFoldSection
          title="基本信息"
          summary={`${issue.assignee?.displayName ?? '未指派'} · ${updatedFmt}`}
          defaultOpen
        >
          <div className="jira_metaGrid">
            <div className="jira_metaCell">
              <span className="jira_metaLabel">经办人</span>
              <span className="jira_metaValue">{issue.assignee?.displayName ?? '未指派'}</span>
            </div>
            <div className="jira_metaCell">
              <span className="jira_metaLabel">报告人</span>
              <span className="jira_metaValue">{issue.reporter?.displayName ?? '—'}</span>
            </div>
            <div className="jira_metaCell">
              <span className="jira_metaLabel">创建时间</span>
              <span className="jira_metaValue jira_mono">{createdFmt}</span>
            </div>
            <div className="jira_metaCell">
              <span className="jira_metaLabel">更新时间</span>
              <span className="jira_metaValue jira_mono">{updatedFmt}</span>
            </div>
            {issue.labels.length > 0 && (
              <div className="jira_metaCell jira_metaCellWide">
                <span className="jira_metaLabel">标签</span>
                <div className="jira_labelChips">
                  {issue.labels.map((lb) => (
                    <span key={lb} className="jira_badge">
                      {lb}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </DetailFoldSection>

        <DetailFoldSection
          title="描述"
          summary={descriptionHtml ? undefined : '无描述'}
          defaultOpen
        >
          {descriptionHtml ? (
            <div className="jira_wiki" dangerouslySetInnerHTML={{ __html: descriptionHtml }} />
          ) : (
            <div className="jira_muted">无描述</div>
          )}
        </DetailFoldSection>

        {fieldEntries.length > 0 && (
          <DetailFoldSection
            title="扩展与自定义字段"
            summary={`${fieldEntries.length} 项`}
            defaultOpen
            dataAttr="data-dsh-jira-panel-custom-fields"
          >
            <div className="jira_extGrid">
              {fieldEntries.map((field) => (
                <div
                  key={field.id}
                  className={
                    isWideFieldValue(field)
                      ? 'jira_metaCell jira_metaCellWide'
                      : 'jira_metaCell'
                  }
                >
                  <JiraTooltip content={`字段 ID：${field.id}`}>
                    <span className="jira_metaLabel">{field.name}</span>
                  </JiraTooltip>
                  <div className="jira_metaValue">
                    <CollapsibleFieldValue field={field} attachments={attachments} />
                  </div>
                </div>
              ))}
            </div>
          </DetailFoldSection>
        )}

        {attachments.length > 0 && (
          <DetailFoldSection
            title="附件"
            summary={`${attachments.length} 个`}
            defaultOpen
            dataAttr="data-dsh-jira-panel-attachments"
          >
            <ul className="jira_attachmentList">
              {attachments.map((att) => {
                const isImage = att.mimeType.toLowerCase().startsWith('image/');
                return (
                  <li key={att.id} className="jira_attachmentItem">
                    <span className="jira_attachmentIcon" aria-hidden="true">
                      {isImage ? (
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
                          <rect
                            x="3"
                            y="4"
                            width="18"
                            height="16"
                            rx="2"
                            stroke="currentColor"
                            strokeWidth="1.7"
                          />
                          <circle cx="8.5" cy="9.5" r="1.5" fill="currentColor" />
                          <path
                            d="M21 16l-5-5-6 6-2.5-2.5L3 19"
                            stroke="currentColor"
                            strokeWidth="1.7"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      ) : (
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
                          <path
                            d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"
                            stroke="currentColor"
                            strokeWidth="1.7"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      )}
                    </span>
                    <div className="jira_attachmentInfo">
                      <div className="jira_attachmentTop">
                        {isSafeHttpUrl(att.content) ? (
                          <JiraTooltip content="在浏览器中打开附件">
                            <a
                              className="jira_attachmentLink"
                              href={att.content}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              {att.filename}
                            </a>
                          </JiraTooltip>
                        ) : (
                          <span className="jira_wrapText">{att.filename}</span>
                        )}
                        {isImage && <span className="jira_badge">图片</span>}
                      </div>
                      <div className="jira_attachmentMeta jira_mono">
                        <span>{formatFileSize(att.size)}</span>
                        {att.created && <span>{formatDateTime(att.created)}</span>}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </DetailFoldSection>
        )}

        <DetailFoldSection
          title="评论"
          summary={`${comments.length} 条`}
          defaultOpen
          dataAttr="data-dsh-jira-panel-comments"
        >
          {comments.length === 0 ? (
            <div className="jira_muted">暂无评论</div>
          ) : (
            <div className="jira_commentList">
              {comments.map((c) => {
                const html = renderJiraWikiToSafeHtml(c.body, attachments);
                return (
                  <article key={c.id} className="jira_commentCard">
                    <div className="jira_commentMeta">
                      <strong>{c.author?.displayName ?? '未知用户'}</strong>
                      <span className="jira_muted jira_mono">{formatDateTime(c.created)}</span>
                    </div>
                    <div className="jira_wiki" dangerouslySetInnerHTML={{ __html: html }} />
                  </article>
                );
              })}
            </div>
          )}
        </DetailFoldSection>
        </div>
        {loading && <JiraPanelLoadingOverlay label="正在刷新详情…" />}
      </div>
    </div>
  );
}
