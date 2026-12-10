'use client';

import React, { useState } from 'react';
import {
  api,
  type ProjectGroupColor,
  type ProjectGroupRecord,
} from '@/lib/api';

const COLOR_OPTIONS: Array<{ value: ProjectGroupColor; label: string; dotClass: string }> = [
  { value: 'cyan', label: 'Cyan', dotClass: 'bg-cyan-400' },
  { value: 'emerald', label: 'Emerald', dotClass: 'bg-emerald-400' },
  { value: 'violet', label: 'Violet', dotClass: 'bg-violet-400' },
  { value: 'amber', label: 'Amber', dotClass: 'bg-amber-400' },
  { value: 'rose', label: 'Rose', dotClass: 'bg-rose-400' },
  { value: 'sky', label: 'Sky', dotClass: 'bg-sky-400' },
  { value: 'slate', label: 'Slate', dotClass: 'bg-slate-400' },
];

export function groupBadgeClass(color?: string | null): string {
  switch (color) {
    case 'emerald':
      return 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40';
    case 'violet':
      return 'bg-violet-500/15 text-violet-300 ring-1 ring-violet-500/40';
    case 'amber':
      return 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/40';
    case 'rose':
      return 'bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/40';
    case 'sky':
      return 'bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/40';
    case 'slate':
      return 'bg-slate-500/20 text-slate-300 ring-1 ring-slate-500/40';
    case 'cyan':
    default:
      return 'bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-500/40';
  }
}

interface ProjectGroupManagerModalProps {
  open: boolean;
  groups: ProjectGroupRecord[];
  onClose: () => void;
  onChanged: () => void;
}

export function ProjectGroupManagerModal({
  open,
  groups,
  onClose,
  onChanged,
}: ProjectGroupManagerModalProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState<ProjectGroupColor>('cyan');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  function resetForm() {
    setEditingId(null);
    setName('');
    setDescription('');
    setColor('cyan');
    setError(null);
  }

  function startEdit(group: ProjectGroupRecord) {
    setEditingId(group.id);
    setName(group.name);
    setDescription(group.description ?? '');
    setColor((group.color as ProjectGroupColor) || 'cyan');
    setError(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('กรุณาระบุชื่อ Group');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (editingId) {
        await api.updateProjectGroup(editingId, {
          name: name.trim(),
          description: description.trim() || null,
          color,
        });
      } else {
        await api.createProjectGroup({
          name: name.trim(),
          description: description.trim() || null,
          color,
        });
      }
      resetForm();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถบันทึก Group ได้');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(group: ProjectGroupRecord) {
    if (
      !window.confirm(
        `ยืนยันการลบ Group "${group.name}"? โปรเจกต์ที่อยู่ใน Group นี้จะไม่ถูกลบและจะย้ายเป็น Ungrouped`,
      )
    ) {
      return;
    }
    setDeletingId(group.id);
    setError(null);
    try {
      await api.deleteProjectGroup(group.id);
      if (editingId === group.id) resetForm();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถลบ Group ได้');
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col rounded-xl border border-slate-700 bg-surface-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <h2 className="text-base font-semibold text-white">จัดการ Project Groups</h2>
          <button
            type="button"
            onClick={() => {
              resetForm();
              onClose();
            }}
            className="rounded-md px-2 py-1 text-xs text-slate-400 hover:bg-surface-800 hover:text-white"
          >
            ปิด
          </button>
        </div>

        <div className="space-y-5 overflow-y-auto p-5">
          {error && (
            <div className="rounded-md border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
              {error}
            </div>
          )}

          {/* Create / Edit form */}
          <form
            onSubmit={handleSubmit}
            className="space-y-3 rounded-lg border border-slate-800 bg-surface-950/70 p-4"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200">
                {editingId ? 'แก้ไข Group' : '+ สร้าง Group ใหม่'}
              </span>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-xs text-slate-400 hover:text-white"
                >
                  ยกเลิกการแก้ไข
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  ชื่อ Group <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  placeholder="เช่น Frontend Team, acme-corp"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-md border border-slate-700 bg-surface-900 px-3 py-1.5 text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">คำอธิบาย (ไม่บังคับ)</label>
                <input
                  type="text"
                  maxLength={300}
                  placeholder="รายละเอียดเพิ่มเติม"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-md border border-slate-700 bg-surface-900 px-3 py-1.5 text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs text-slate-400">สีป้าย (Badge)</label>
              <div className="flex flex-wrap items-center gap-2">
                {COLOR_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setColor(opt.value)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs transition ${
                      color === opt.value
                        ? 'bg-slate-700 text-white ring-2 ring-cyan-400'
                        : 'bg-surface-900 text-slate-300 ring-1 ring-slate-700 hover:bg-surface-800'
                    }`}
                  >
                    <span className={`h-2 w-2 rounded-full ${opt.dotClass}`} />
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={saving}
                className="rounded-md bg-cyan-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
              >
                {saving ? 'กำลังบันทึก...' : editingId ? 'บันทึกการแก้ไข' : 'สร้าง Group'}
              </button>
            </div>
          </form>

          {/* Existing groups list */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-slate-400">
              รายการ Group ทั้งหมด ({groups.length})
            </div>
            {groups.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
                ยังไม่มี Project Group — สร้างด้านบนได้เลย
              </div>
            ) : (
              <div className="divide-y divide-slate-800 rounded-lg border border-slate-800 bg-surface-950/50">
                {groups.map((g) => (
                  <div
                    key={g.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${groupBadgeClass(
                            g.color,
                          )}`}
                        >
                          {g.name}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {g.projectCount ?? 0} โปรเจกต์
                        </span>
                      </div>
                      {g.description && (
                        <p className="mt-1 truncate text-xs text-slate-400">{g.description}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => startEdit(g)}
                        className="rounded px-2 py-1 text-xs text-slate-300 hover:bg-surface-800 hover:text-white"
                      >
                        แก้ไข
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === g.id}
                        onClick={() => void handleDelete(g)}
                        className="rounded px-2 py-1 text-xs text-rose-400 hover:bg-rose-950/40 hover:text-rose-300 disabled:opacity-50"
                      >
                        ลบ
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
