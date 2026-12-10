'use client';

import Link from 'next/link';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  api,
  ApiError,
  type CredentialRecord,
  type ProjectRecord,
  type TemplateRecord,
} from '@/lib/api';
import { ProjectFormModal } from '@/components/ProjectFormModal';

function statusBadgeClass(status: string): string {
  switch (status.toLowerCase()) {
    case 'completed':
    case 'success':
      return 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40';
    case 'running':
      return 'bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/40';
    case 'queued':
    case 'pending':
      return 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/40';
    case 'failed':
    case 'error':
      return 'bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/40';
    case 'cancelled':
      return 'bg-slate-500/20 text-slate-300 ring-1 ring-slate-500/40';
    default:
      return 'bg-slate-700/60 text-slate-300 ring-1 ring-slate-600';
  }
}

export default function ProjectsPage() {
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [credentials, setCredentials] = useState<CredentialRecord[]>([]);
  const [templates, setTemplates] = useState<TemplateRecord[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unauthorized, setUnauthorized] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<ProjectRecord | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    setUnauthorized(false);
    try {
      const [projRes, credRes, tmplRes] = await Promise.all([
        api.listProjects(),
        api.listCredentials(),
        api.listTemplates(),
      ]);
      setProjects(projRes.projects);
      setCredentials(credRes.credentials);
      setTemplates(tmplRes.templates);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUnauthorized(true);
      } else {
        setError(err instanceof Error ? err.message : 'ไม่สามารถโหลดรายการโปรเจกต์ได้');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) => p.name.toLowerCase().includes(q) || p.repoUrl.toLowerCase().includes(q),
    );
  }, [projects, search]);

  async function handleDelete(project: ProjectRecord) {
    if (!window.confirm(`ยืนยันการลบโปรเจกต์ "${project.name}"? (ประวัติการสแกนเดิมจะไม่ถูกลบ)`)) {
      return;
    }
    setDeletingId(project.id);
    setError(null);
    try {
      await api.deleteProject(project.id);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถลบโปรเจกต์ได้');
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-white">Projects</h1>
          <p className="mt-1 text-sm text-slate-400">
            จัดกลุ่มการสแกนตาม Git Repository URL พร้อมกำหนดค่าเริ่มต้น Branch, Template และ
            Credential ประจำโปรเจกต์
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            className="rounded-md border border-slate-700 bg-surface-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-surface-700"
          >
            Refresh
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingProject(null);
              setModalOpen(true);
            }}
            disabled={unauthorized}
            className="rounded-md bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
          >
            + สร้างโปรเจกต์
          </button>
        </div>
      </div>

      {unauthorized && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-5 text-sm text-amber-200">
          <div className="font-semibold text-amber-300">กรุณาเข้าสู่ระบบก่อนใช้งาน</div>
          <p className="mt-1 text-amber-200/90">
            เข้าสู่ระบบหรือสมัครบัญชีที่หน้า Settings เพื่อจัดการโปรเจกต์และดูประวัติการสแกน
          </p>
          <Link
            href="/settings"
            className="mt-3 inline-block rounded-md bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
          >
            ไปที่ Settings &amp; Sign In
          </Link>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-4 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* Search bar */}
      {!unauthorized && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ค้นหาชื่อโปรเจกต์ หรือ Git URL..."
            className="w-full max-w-md rounded-md border border-slate-700 bg-surface-900 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
          />
          <div className="text-xs text-slate-400">
            ทั้งหมด {filteredProjects.length} โปรเจกต์
          </div>
        </div>
      )}

      {/* Card Grid */}
      {loading ? (
        <div className="rounded-lg border border-slate-800 bg-surface-900 p-10 text-center text-sm text-slate-400">
          กำลังโหลดรายการโปรเจกต์...
        </div>
      ) : filteredProjects.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-700 bg-surface-900/60 p-10 text-center">
          <p className="text-sm text-slate-300">ยังไม่มีโปรเจกต์ในระบบ</p>
          <p className="mt-1 text-xs text-slate-400">
            กดปุ่ม &ldquo;+ สร้างโปรเจกต์&rdquo; เพื่อเพิ่ม Git Repository และตั้งค่าเริ่มต้นสำหรับการสแกน
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredProjects.map((project) => {
            const latest = project.latestScan;
            const counts = latest?.summaryCountsJson ?? {};
            return (
              <div
                key={project.id}
                className="flex flex-col justify-between rounded-xl border border-slate-800 bg-surface-900 p-5 transition-colors hover:border-slate-700"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        href={`/projects/${project.id}`}
                        className="block truncate text-base font-semibold text-white hover:text-cyan-300"
                      >
                        {project.name}
                      </Link>
                      <div className="mt-0.5 break-all font-mono text-xs text-slate-400">
                        {project.repoUrl}
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-slate-800 px-2.5 py-0.5 text-[11px] font-medium text-slate-300">
                      {project.scanCount ?? 0} scans
                    </span>
                  </div>

                  {/* Defaults */}
                  <div className="space-y-1.5 rounded-lg bg-surface-950/70 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-400">Branch:</span>
                      <span className="truncate font-mono text-slate-200">
                        {project.defaultBranch}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-400">Template:</span>
                      <span className="truncate text-slate-200">
                        {project.defaultTemplateName ?? '.gitlab-ci.yml ของ Repo'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-400">Credential:</span>
                      <span className="truncate text-slate-200">
                        {project.defaultCredentialName ?? 'ไม่ใช้ (Public)'}
                      </span>
                    </div>
                  </div>

                  {/* Latest scan status */}
                  {latest ? (
                    <div className="space-y-2 border-t border-slate-800 pt-3">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-400">สแกนล่าสุด:</span>
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${statusBadgeClass(
                            latest.status,
                          )}`}
                        >
                          {latest.status}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1 text-[11px] font-semibold">
                        <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-rose-300">
                          C: {counts.critical ?? 0}
                        </span>
                        <span className="rounded bg-orange-500/20 px-1.5 py-0.5 text-orange-300">
                          H: {counts.high ?? 0}
                        </span>
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-300">
                          M: {counts.medium ?? 0}
                        </span>
                        <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-sky-300">
                          L: {counts.low ?? 0}
                        </span>
                        <span className="rounded bg-slate-600/30 px-1.5 py-0.5 text-slate-300">
                          I: {counts.info ?? 0}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="border-t border-slate-800 pt-3 text-xs text-slate-500">
                      ยังไม่มีประวัติการสแกน
                    </div>
                  )}
                </div>

                {/* Actions */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/scans/new?projectId=${project.id}`}
                      className="rounded-md bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500"
                    >
                      สแกนทันที
                    </Link>
                    <Link
                      href={`/projects/${project.id}`}
                      className="rounded-md border border-slate-700 bg-surface-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-surface-700"
                    >
                      ดูประวัติ
                    </Link>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingProject(project);
                        setModalOpen(true);
                      }}
                      className="rounded px-2 py-1 text-xs text-slate-400 hover:bg-surface-800 hover:text-white"
                    >
                      แก้ไข
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === project.id}
                      onClick={() => void handleDelete(project)}
                      className="rounded px-2 py-1 text-xs text-rose-400 hover:bg-rose-950/40 hover:text-rose-300 disabled:opacity-50"
                    >
                      ลบ
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ProjectFormModal
        open={modalOpen}
        editingProject={editingProject}
        credentials={credentials}
        templates={templates}
        onClose={() => setModalOpen(false)}
        onSaved={() => void loadData()}
      />
    </div>
  );
}
