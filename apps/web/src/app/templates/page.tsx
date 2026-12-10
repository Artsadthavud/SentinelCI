'use client';

import Link from 'next/link';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  api,
  ApiError,
  type CredentialRecord,
  type TemplateRecord,
  type TemplateSourceRecord,
  type TemplateValidationResponse,
} from '@/lib/api';
import { YamlEditor } from '@/components/YamlEditor';

const NEW_TEMPLATE_STARTER = `stages:
  - security

trivy-fs:
  stage: security
  image: aquasec/trivy:latest
  script:
    - trivy fs --format json --output trivy-report.json .
  artifacts:
    paths:
      - trivy-report.json
`;

export default function TemplatesPage() {
  const [sources, setSources] = useState<TemplateSourceRecord[]>([]);
  const [templates, setTemplates] = useState<TemplateRecord[]>([]);
  const [credentials, setCredentials] = useState<CredentialRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [unauthorized, setUnauthorized] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Git Template Source registration form
  const [sourceName, setSourceName] = useState('');
  const [sourceGitUrl, setSourceGitUrl] = useState('');
  const [sourceBranch, setSourceBranch] = useState('main');
  const [sourceCredId, setSourceCredId] = useState('');
  const [creatingSource, setCreatingSource] = useState(false);
  const [syncingSourceId, setSyncingSourceId] = useState<string | null>(null);

  // Folder tree & editor state
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [editorFolderPath, setEditorFolderPath] = useState('/custom');
  const [editorName, setEditorName] = useState('custom-security.yml');
  const [editorYaml, setEditorYaml] = useState(NEW_TEMPLATE_STARTER);
  const [liveValidation, setLiveValidation] = useState<TemplateValidationResponse | null>(null);
  const [savingTemplate, setSavingTemplate] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    setUnauthorized(false);
    try {
      const [srcRes, tmplRes, credRes] = await Promise.all([
        api.listTemplateSources(),
        api.listTemplates(),
        api.listCredentials(),
      ]);
      setSources(srcRes.sources);
      setTemplates(tmplRes.templates);
      setCredentials(credRes.credentials);

      // Expand all folders by default
      const initialExpanded: Record<string, boolean> = {};
      for (const t of tmplRes.templates) {
        initialExpanded[t.folderPath || '/'] = true;
      }
      setExpandedFolders(initialExpanded);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUnauthorized(true);
      } else {
        setError(err instanceof Error ? err.message : 'Failed to load templates');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const folderTree = useMemo(() => {
    const map = new Map<string, TemplateRecord[]>();
    for (const tmpl of templates) {
      const folder = tmpl.folderPath || '/';
      const list = map.get(folder) ?? [];
      list.push(tmpl);
      map.set(folder, list);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([folder, items]) => ({
        folder,
        items: items.sort((a, b) => a.name.localeCompare(b.name)),
      }));
  }, [templates]);

  function selectTemplate(tmpl: TemplateRecord) {
    setSelectedTemplateId(tmpl.id);
    setEditorFolderPath(tmpl.folderPath);
    setEditorName(tmpl.name);
    setEditorYaml(tmpl.yamlContent);
    setNotice(null);
  }

  function startNewCustomTemplate() {
    setSelectedTemplateId(null);
    setEditorFolderPath('/custom');
    setEditorName('new-scanner.yml');
    setEditorYaml(NEW_TEMPLATE_STARTER);
    setNotice(null);
  }

  async function handleRegisterSource(e: React.FormEvent) {
    e.preventDefault();
    setCreatingSource(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.createTemplateSource({
        name: sourceName.trim(),
        gitUrl: sourceGitUrl.trim(),
        branch: sourceBranch.trim() || 'main',
        credentialId: sourceCredId || null,
      });
      setSources((prev) => [res.source, ...prev]);
      setSourceName('');
      setSourceGitUrl('');
      setSourceBranch('main');
      setSourceCredId('');
      setNotice(`Registered template source "${res.source.name}". Click "Sync Now" to import YAML files.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to register template source');
    } finally {
      setCreatingSource(false);
    }
  }

  async function handleSyncSource(sourceId: string) {
    setSyncingSourceId(sourceId);
    setError(null);
    setNotice(null);
    try {
      const res = await api.syncTemplateSource(sourceId);
      setNotice(`Synced ${res.syncedCount} template(s) from "${res.source.name}".`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to sync template source');
    } finally {
      setSyncingSourceId(null);
    }
  }

  async function handleSaveTemplate(e: React.FormEvent) {
    e.preventDefault();
    setSavingTemplate(true);
    setError(null);
    setNotice(null);
    try {
      if (selectedTemplateId) {
        const res = await api.updateTemplate(selectedTemplateId, {
          folderPath: editorFolderPath.trim() || '/',
          name: editorName.trim(),
          yamlContent: editorYaml,
        });
        setTemplates((prev) =>
          prev.map((t) => (t.id === res.template.id ? res.template : t)),
        );
        setNotice(`Updated template "${res.template.name}".`);
      } else {
        const res = await api.createTemplate({
          folderPath: editorFolderPath.trim() || '/',
          name: editorName.trim(),
          yamlContent: editorYaml,
        });
        setTemplates((prev) => [res.template, ...prev]);
        setSelectedTemplateId(res.template.id);
        setExpandedFolders((prev) => ({ ...prev, [res.template.folderPath]: true }));
        setNotice(`Saved custom template "${res.template.name}".`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save template');
    } finally {
      setSavingTemplate(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">Templates Manager</h1>
        <p className="mt-1 text-sm text-slate-400">
          Sync GitLab CI security templates from Git repositories or author custom YAML templates
          with live policy validation.
        </p>
      </div>

      {unauthorized && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-4 text-sm text-amber-200">
          Please{' '}
          <Link href="/settings" className="font-semibold underline">
            sign in via Settings
          </Link>{' '}
          to manage templates.
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-4 text-sm text-rose-200">
          {error}
        </div>
      )}

      {notice && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/30 p-4 text-sm text-emerald-200">
          {notice}
        </div>
      )}

      {/* Git Template Sources */}
      <div className="rounded-lg border border-slate-800 bg-surface-900 p-5 space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
          Git Template Sources
        </h2>

        <form
          onSubmit={handleRegisterSource}
          className="grid grid-cols-1 gap-3 md:grid-cols-12"
        >
          <input
            type="text"
            required
            placeholder="Source Name (e.g. Corp Security CI)"
            value={sourceName}
            onChange={(e) => setSourceName(e.target.value)}
            className="rounded-md border border-slate-700 bg-surface-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none md:col-span-3"
          />
          <input
            type="url"
            required
            placeholder="https://gitlab.example.com/sec/templates.git"
            value={sourceGitUrl}
            onChange={(e) => setSourceGitUrl(e.target.value)}
            className="rounded-md border border-slate-700 bg-surface-950 px-3 py-2 font-mono text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none md:col-span-4"
          />
          <input
            type="text"
            required
            placeholder="Branch"
            value={sourceBranch}
            onChange={(e) => setSourceBranch(e.target.value)}
            className="rounded-md border border-slate-700 bg-surface-950 px-3 py-2 font-mono text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none md:col-span-1"
          />
          <select
            value={sourceCredId}
            onChange={(e) => setSourceCredId(e.target.value)}
            className="rounded-md border border-slate-700 bg-surface-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none md:col-span-2"
          >
            <option value="">No credential</option>
            {credentials.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.type})
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={creatingSource || unauthorized}
            className="rounded-md bg-cyan-600 px-3 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50 md:col-span-2"
          >
            {creatingSource ? 'Adding...' : 'Register Source'}
          </button>
        </form>

        {sources.length > 0 && (
          <div className="divide-y divide-slate-800 rounded-md border border-slate-800 bg-surface-950/60">
            {sources.map((src) => (
              <div
                key={src.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
              >
                <div>
                  <div className="font-semibold text-white">{src.name}</div>
                  <div className="mt-0.5 font-mono text-slate-400">
                    {src.gitUrl} <span className="text-cyan-400">({src.branch})</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    Last Synced:{' '}
                    {src.lastSyncedAt ? new Date(src.lastSyncedAt).toLocaleString() : 'Never'}
                    {src.lastCommitSha ? ` • SHA ${src.lastCommitSha.slice(0, 10)}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSyncSource(src.id)}
                  disabled={syncingSourceId === src.id}
                  className="rounded-md border border-cyan-500/40 bg-cyan-950/40 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-900/50 disabled:opacity-50"
                >
                  {syncingSourceId === src.id ? 'Syncing...' : 'Sync Now'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Folder Tree Browser + Live Monaco Editor */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Folder Tree */}
        <div className="rounded-lg border border-slate-800 bg-surface-900 p-4 lg:col-span-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h2 className="text-sm font-semibold text-white">Template Folder Tree</h2>
            <button
              type="button"
              onClick={startNewCustomTemplate}
              className="rounded bg-slate-800 px-2.5 py-1 text-xs font-medium text-cyan-300 hover:bg-slate-700"
            >
              + New Custom
            </button>
          </div>

          {loading ? (
            <div className="py-6 text-center text-xs text-slate-400">Loading templates...</div>
          ) : folderTree.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-400">
              No templates yet. Sync a Git source or create a custom template.
            </div>
          ) : (
            <div className="mt-3 space-y-2 text-xs">
              {folderTree.map(({ folder, items }) => {
                const isOpen = expandedFolders[folder] ?? true;
                return (
                  <div key={folder} className="rounded border border-slate-800/80 bg-surface-950/50">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedFolders((prev) => ({ ...prev, [folder]: !isOpen }))
                      }
                      className="flex w-full items-center justify-between px-3 py-2 text-left font-mono font-medium text-slate-300 hover:text-white"
                    >
                      <span>
                        {isOpen ? '▾' : '▸'} {folder}
                      </span>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                        {items.length}
                      </span>
                    </button>
                    {isOpen && (
                      <div className="border-t border-slate-800/70 p-1.5 space-y-1">
                        {items.map((tmpl) => {
                          const selected = tmpl.id === selectedTemplateId;
                          return (
                            <button
                              key={tmpl.id}
                              type="button"
                              onClick={() => selectTemplate(tmpl)}
                              className={`flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left font-mono transition-colors ${
                                selected
                                  ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-500/40'
                                  : 'text-slate-300 hover:bg-surface-800 hover:text-white'
                              }`}
                            >
                              <span className="truncate">{tmpl.name}</span>
                              {tmpl.sourceId && (
                                <span className="ml-2 rounded bg-slate-800 px-1 text-[10px] text-slate-400">
                                  git
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Editor & Save Form */}
        <div className="rounded-lg border border-slate-800 bg-surface-900 p-5 lg:col-span-8">
          <form onSubmit={handleSaveTemplate} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white">
                {selectedTemplateId ? 'Edit Template' : 'New Custom Template'}
              </h2>
              {liveValidation && (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                    liveValidation.valid
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-rose-500/15 text-rose-300'
                  }`}
                >
                  {liveValidation.valid ? 'Live check: Valid' : 'Live check: Issues'}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Folder Path
                </label>
                <input
                  type="text"
                  required
                  value={editorFolderPath}
                  onChange={(e) => setEditorFolderPath(e.target.value)}
                  className="w-full rounded-md border border-slate-700 bg-surface-950 px-3 py-1.5 font-mono text-xs text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Template Name
                </label>
                <input
                  type="text"
                  required
                  value={editorName}
                  onChange={(e) => setEditorName(e.target.value)}
                  className="w-full rounded-md border border-slate-700 bg-surface-950 px-3 py-1.5 font-mono text-xs text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>
            </div>

            <YamlEditor
              value={editorYaml}
              onChange={setEditorYaml}
              autoValidate
              onValidationChange={setLiveValidation}
              height="420px"
            />

            <div className="flex items-center justify-end gap-3">
              <button
                type="submit"
                disabled={savingTemplate || unauthorized}
                className="rounded-md bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
              >
                {savingTemplate
                  ? 'Saving...'
                  : selectedTemplateId
                    ? 'Update Template'
                    : 'Save Custom Template'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
