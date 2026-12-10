'use client';

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';
import { api, ApiError, type ProjectRecord, type ScanRecord } from '@/lib/api';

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

export default function DashboardPage() {
  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unauthorized, setUnauthorized] = useState(false);

  const loadScans = useCallback(async () => {
    setLoading(true);
    setError(null);
    setUnauthorized(false);
    try {
      const [scanRes, projectRes] = await Promise.all([api.listScans(), api.listProjects()]);
      setScans(scanRes.scans);
      setProjects(projectRes.projects);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUnauthorized(true);
      } else {
        setError(err instanceof Error ? err.message : 'Failed to load scans');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadScans();
  }, [loadScans]);

  // Summary cards use each project's latest *completed* scan only.
  // Re-scanning a project replaces its numbers instead of adding to them.
  const scannedProjects = projects.filter((p) => (p.scanCount ?? 0) > 0).length;
  const activeScans = scans.filter(
    (s) => s.status === 'running' || s.status === 'queued',
  ).length;
  const latestCompletedScans = projects
    .map((p) => p.latestCompletedScan)
    .filter((s): s is NonNullable<typeof s> => s != null);
  const projectsWithCompleted = latestCompletedScans.length;
  const latestCompletedIds = new Set(latestCompletedScans.map((s) => s.id));
  const criticalHighTotal = latestCompletedScans.reduce((acc, s) => {
    const counts = s.summaryCountsJson;
    return acc + (counts?.critical ?? 0) + (counts?.high ?? 0);
  }, 0);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Security Dashboard</h1>
          <p className="mt-1 text-sm text-slate-400">
            Monitor GitLab CI security pipeline runs, severity summaries, and external tracker syncs.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void loadScans()}
            className="rounded-md border border-slate-700 bg-surface-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-surface-700"
          >
            Refresh
          </button>
          <Link
            href="/scans/new"
            className="rounded-md bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500"
          >
            Start New Scan
          </Link>
        </div>
      </div>

      {unauthorized && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-5 text-sm text-amber-200">
          <div className="font-semibold text-amber-300">Authentication Required</div>
          <p className="mt-1 text-amber-200/90">
            Sign in or register an admin account in Settings to view and launch security scans.
          </p>
          <Link
            href="/settings"
            className="mt-3 inline-block rounded-md bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
          >
            Go to Settings &amp; Sign In
          </Link>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-4 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* Quick Stats */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-800 bg-surface-900 p-4">
          <div className="text-xs font-medium uppercase tracking-wider text-slate-400">
            Projects Scanned
          </div>
          <div className="mt-2 text-3xl font-bold text-white">{scannedProjects}</div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-surface-900 p-4">
          <div className="text-xs font-medium uppercase tracking-wider text-slate-400">
            Active (Queued / Running)
          </div>
          <div className="mt-2 text-3xl font-bold text-sky-400">{activeScans}</div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-surface-900 p-4">
          <div className="text-xs font-medium uppercase tracking-wider text-slate-400">
            Projects with Completed Scan
          </div>
          <div className="mt-2 text-3xl font-bold text-emerald-400">{projectsWithCompleted}</div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-surface-900 p-4">
          <div className="text-xs font-medium uppercase tracking-wider text-slate-400">
            Critical + High (Latest per Project)
          </div>
          <div className="mt-2 text-3xl font-bold text-rose-400">{criticalHighTotal}</div>
        </div>
      </div>
      <p className="-mt-3 text-xs text-slate-500">
        Summary counts use each project&apos;s latest completed scan. Re-running a scan replaces its
        numbers instead of adding to them. Projects without a completed scan are not counted.
      </p>

      {/* Recent Scans Table */}
      <div className="overflow-hidden rounded-lg border border-slate-800 bg-surface-900">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <h2 className="text-sm font-semibold text-white">Recent Scans</h2>
          <span className="text-xs text-slate-400">{scans.length} records</span>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-400">Loading recent scans...</div>
        ) : scans.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            No scans yet.{' '}
            <Link href="/scans/new" className="text-cyan-400 underline hover:text-cyan-300">
              Launch your first security scan
            </Link>
            .
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-800 text-left text-sm">
              <thead className="bg-surface-800/60 text-xs uppercase text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">Repository</th>
                  <th className="px-5 py-3 font-medium">Branch</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium">Severity Summary</th>
                  <th className="px-5 py-3 font-medium">Created</th>
                  <th className="px-5 py-3 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {scans.map((scan) => {
                  const counts = scan.summaryCountsJson ?? {};
                  return (
                    <tr key={scan.id} className="hover:bg-surface-800/40">
                      <td className="px-5 py-3.5">
                        <Link
                          href={`/scans/${scan.id}`}
                          className="font-mono text-xs font-medium text-cyan-300 hover:underline"
                        >
                          {scan.repoUrl}
                        </Link>
                        {latestCompletedIds.has(scan.id) && (
                          <span className="ml-2 rounded bg-emerald-500/15 px-1.5 py-0.5 align-middle text-[10px] font-semibold uppercase text-emerald-300 ring-1 ring-emerald-500/40">
                            Latest
                          </span>
                        )}
                        {scan.commitSha && (
                          <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                            {scan.commitSha.slice(0, 10)}
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-300">
                        {scan.branch}
                      </td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${statusBadgeClass(
                            scan.status,
                          )}`}
                        >
                          {scan.status}
                        </span>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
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
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-400">
                        {new Date(scan.createdAt).toLocaleString()}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <Link
                          href={`/scans/${scan.id}`}
                          className="rounded border border-slate-700 bg-surface-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-cyan-500/50 hover:text-cyan-300"
                        >
                          View Details
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
