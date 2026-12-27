import { useEffect, useMemo, useRef, useState } from 'react';
import {
  listProjects,
  saveBinding,
  type ProjectDto,
  type WorkspaceBinding,
} from '../api.js';

export interface InlineBindingFormProps {
  workspaceId: string;
  sessionId?: string;
  initialBinding: WorkspaceBinding | null;
  initialMode?: 'projectKey' | 'jql';
  embeddedInModal?: boolean;
  onSaved: (nextBinding: WorkspaceBinding | null) => void;
  onCancel?: () => void;
}

/**
 * Panel bind/edit/unbind form (C-10: shares /jira/api/bindings.update with SettingsCard).
 * Uses a custom styled project picker dropdown instead of native HTML `<datalist>`.
 * Draft state resets ONLY when workspaceId or sessionId changes — NEVER on periodic list polling.
 */
export function InlineBindingForm(props: InlineBindingFormProps) {
  const {
    workspaceId,
    sessionId,
    initialBinding,
    initialMode,
    embeddedInModal = false,
    onSaved,
    onCancel,
  } = props;

  const [mode, setMode] = useState<'projectKey' | 'jql'>(() =>
    initialMode ?? (initialBinding?.jql ? 'jql' : 'projectKey'),
  );
  const [projectKey, setProjectKey] = useState(() => initialBinding?.projectKey ?? '');
  const [jql, setJql] = useState(() => initialBinding?.jql ?? '');
  const [label, setLabel] = useState(() => initialBinding?.label ?? '');
  const [projects, setProjects] = useState<ProjectDto[]>([]);
  const [comboOpen, setComboOpen] = useState(false);
  const [comboIdx, setComboIdx] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const comboRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMode(initialMode ?? (initialBinding?.jql ? 'jql' : 'projectKey'));
    setProjectKey(initialBinding?.projectKey ?? '');
    setJql(initialBinding?.jql ?? '');
    setLabel(initialBinding?.label ?? '');
    setComboOpen(false);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, sessionId]);

  useEffect(() => {
    let active = true;
    const ctrl = new AbortController();
    listProjects(undefined, ctrl.signal)
      .then((list) => {
        if (active) setProjects(list);
      })
      .catch(() => {});
    return () => {
      active = false;
      ctrl.abort();
    };
  }, []);

  useEffect(() => {
    if (!comboOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!comboRef.current?.contains(e.target as Node)) {
        setComboOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [comboOpen]);

  const filteredProjects = useMemo(() => {
    const q = projectKey.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) => p.key.toLowerCase().includes(q) || p.name.toLowerCase().includes(q),
    );
  }, [projects, projectKey]);

  const handleSave = async () => {
    setBusy(true);
    setError(null);
    try {
      const trimmedLabel = label.trim();
      const payload: WorkspaceBinding =
        mode === 'projectKey'
          ? { projectKey: projectKey.trim() }
          : {
              jql: jql.trim(),
              ...(trimmedLabel ? { label: trimmedLabel } : {}),
            };
      const res = await saveBinding(workspaceId, payload);
      onSaved(res.binding);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUnbind = async () => {
    setBusy(true);
    setError(null);
    try {
      await saveBinding(workspaceId, null);
      onSaved(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={embeddedInModal ? 'jira_inlineForm jira_inlineFormModal' : 'jira_inlineForm'}
      data-dsh-jira-panel-inline-binding=""
    >
      <div className="jira_modeToggle">
        <button
          type="button"
          className={mode === 'projectKey' ? 'jira_pillBtn jira_pillBtnActive' : 'jira_pillBtn'}
          onClick={() => setMode('projectKey')}
          disabled={busy}
        >
          项目 KEY
        </button>
        <button
          type="button"
          className={mode === 'jql' ? 'jira_pillBtn jira_pillBtnActive' : 'jira_pillBtn'}
          onClick={() => setMode('jql')}
          disabled={busy}
        >
          自定义 JQL
        </button>
      </div>

      {mode === 'projectKey' ? (
        <div className="jira_fieldRow jira_comboWrap" ref={comboRef}>
          <input
            type="text"
            className="jira_input"
            placeholder="输入或选择项目 KEY（例如 PROJ）"
            value={projectKey}
            autoComplete="off"
            onFocus={() => {
              setComboIdx(0);
              setComboOpen(true);
            }}
            onChange={(e) => {
              setProjectKey(e.target.value);
              setComboIdx(0);
              setComboOpen(true);
            }}
            onKeyDown={(e) => {
              if (!comboOpen || filteredProjects.length === 0) return;
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setComboIdx((i) => (i + 1) % filteredProjects.length);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setComboIdx((i) => (i - 1 + filteredProjects.length) % filteredProjects.length);
              } else if (e.key === 'Enter') {
                e.preventDefault();
                const picked = filteredProjects[comboIdx];
                if (picked) {
                  setProjectKey(picked.key);
                  setComboOpen(false);
                }
              } else if (e.key === 'Escape') {
                e.stopPropagation();
                setComboOpen(false);
              }
            }}
            disabled={busy}
          />
          {comboOpen && filteredProjects.length > 0 && (
            <ul className="jira_comboMenu" role="listbox" aria-label="选择 Jira 项目">
              {filteredProjects.map((p, idx) => {
                const isSelected = p.key.toLowerCase() === projectKey.trim().toLowerCase();
                return (
                  <li
                    key={p.id}
                    role="option"
                    aria-selected={isSelected}
                    className={
                      idx === comboIdx
                        ? 'jira_comboOption jira_comboOptionHover'
                        : 'jira_comboOption'
                    }
                    onMouseEnter={() => setComboIdx(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setProjectKey(p.key);
                      setComboOpen(false);
                    }}
                  >
                    <span className="jira_comboKey">{p.key}</span>
                    <span className="jira_comboName">{p.name}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : (
        <>
          <div className="jira_fieldRow">
            <input
              type="text"
              className="jira_input"
              placeholder="显示名称（选填，例如：本周待回归 Bug；留空自动识别项目）"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              maxLength={64}
              disabled={busy}
            />
          </div>
          <div className="jira_fieldRow">
            <textarea
              className="jira_textarea"
              rows={3}
              placeholder='例如 project = "PROJ" AND statusCategory != Done ORDER BY updated DESC'
              value={jql}
              onChange={(e) => setJql(e.target.value)}
              disabled={busy}
            />
          </div>
        </>
      )}

      {error && <div className="jira_errorText">{error}</div>}

      <div className="jira_formActions">
        {onCancel && (
          <button
            type="button"
            className="jira_pillBtn"
            onClick={onCancel}
            disabled={busy}
          >
            取消
          </button>
        )}
        {initialBinding && (
          <button
            type="button"
            className="jira_dangerBtn"
            onClick={handleUnbind}
            disabled={busy}
          >
            解绑
          </button>
        )}
        <button
          type="button"
          className="jira_primaryBtn"
          onClick={handleSave}
          disabled={busy}
        >
          {busy ? '保存中…' : '保存绑定'}
        </button>
      </div>
    </div>
  );
}
