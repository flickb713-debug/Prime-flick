import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Loader2,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { useGuild } from '../../context/GuildContext';
import { runDashboardHealthChecksOwner, type HealthProbeItem } from '../../lib/guildService';

function formatAuditTime(ts: unknown): string {
  if (!ts) return 'Just now';
  try {
    const obj = ts as { toDate?: () => Date; seconds?: number };
    const date =
      typeof obj.toDate === 'function'
        ? obj.toDate()
        : typeof obj.seconds === 'number'
          ? new Date(obj.seconds * 1000)
          : new Date(String(ts));
    if (Number.isNaN(date.getTime())) return 'Recent';
    return date.toLocaleString('en-US', {
      timeZone: 'Asia/Karachi',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Recent';
  }
}

export function DashboardHealthView() {
  const { activityLogs } = useGuild();
  const [checks, setChecks] = useState<HealthProbeItem[]>([]);
  const [running, setRunning] = useState(false);

  const executeProbes = useCallback(async () => {
    setRunning(true);
    try {
      const results = await runDashboardHealthChecksOwner();
      setChecks(results);
    } finally {
      setRunning(false);
    }
  }, []);

  useEffect(() => {
    void executeProbes();
  }, [executeProbes]);

  const healthyCount = checks.filter((c) => c.status === 'healthy').length;
  const warningCount = checks.filter((c) => c.status === 'warning').length;
  const errorCount = checks.filter((c) => c.status === 'error').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#DC143C]/20 border border-[#DC143C]/35 flex items-center justify-center text-[#DC143C]">
            <Activity className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-white">Dashboard Health</h3>
            <p className="text-xs text-[#A1A1AA] mt-0.5">
              Live system diagnostics checking Firebase, Authentication, Storage, Groq AI, and
              Publishing status.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={running}
          onClick={() => void executeProbes()}
          className="min-h-[40px] px-4 rounded-xl bg-[#DC143C] hover:bg-[#b91032] disabled:opacity-50 text-xs font-semibold text-white inline-flex items-center gap-2 cursor-pointer"
        >
          {running ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <RefreshCw className="w-4 h-4" />
          )}
          <span>{running ? 'Running Diagnostics...' : 'Run Live Health Check'}</span>
        </button>
      </div>

      {/* Real Probe Summary */}
      {checks.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-2xl bg-[#303030] border border-[#3A3A3A] p-4">
            <div className="text-xs text-[#A1A1AA]">Healthy Services</div>
            <div className="mt-1 font-mono-tabular text-2xl font-bold text-emerald-400">
              {healthyCount} / {checks.length}
            </div>
          </div>
          <div className="rounded-2xl bg-[#303030] border border-[#3A3A3A] p-4">
            <div className="text-xs text-[#A1A1AA]">Warnings</div>
            <div className="mt-1 font-mono-tabular text-2xl font-bold text-amber-400">
              {warningCount}
            </div>
          </div>
          <div className="rounded-2xl bg-[#303030] border border-[#3A3A3A] p-4">
            <div className="text-xs text-[#A1A1AA]">Failures Detected</div>
            <div className="mt-1 font-mono-tabular text-2xl font-bold text-[#DC143C]">
              {errorCount}
            </div>
          </div>
        </div>
      )}

      {running && checks.length === 0 ? (
        <div className="rounded-2xl bg-[#303030] border border-[#3A3A3A] p-12 flex items-center justify-center gap-3 text-sm text-[#A1A1AA]">
          <Loader2 className="w-5 h-5 animate-spin text-[#DC143C]" />
          <span>Running active connection and API model probes...</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {checks.map((item) => {
            const isOk = item.status === 'healthy';
            const isWarn = item.status === 'warning';
            return (
              <div
                key={item.id}
                className={`rounded-2xl bg-[#303030] border p-4 space-y-2 ${
                  isOk
                    ? 'border-emerald-500/35'
                    : isWarn
                      ? 'border-amber-500/40'
                      : 'border-[#DC143C]/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {isOk ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : isWarn ? (
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-[#DC143C] shrink-0" />
                    )}
                    <span className="text-sm font-bold text-white">{item.label}</span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                      isOk
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : isWarn
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-[#DC143C]/20 text-red-300'
                    }`}
                  >
                    {item.status}
                  </span>
                </div>

                <p className="text-xs text-[#D4D4D8] leading-relaxed break-words">{item.detail}</p>
                <div className="text-[11px] font-mono-tabular text-[#A1A1AA]">
                  Verified: {item.checkedAt} (PKT)
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Owner & AI Administrative Audit Log */}
      <div className="rounded-2xl bg-[#303030] border border-[#3A3A3A] overflow-hidden">
        <div className="px-4 py-3.5 bg-[#171717] border-b border-[#3A3A3A] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-[#DC143C]" />
            <h4 className="text-xs font-bold uppercase tracking-wider text-white">
              Owner & AI Audit Log
            </h4>
          </div>
          <span className="text-[11px] font-mono text-[#A1A1AA]">
            {activityLogs.length} recent record{activityLogs.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="divide-y divide-[#3A3A3A] max-h-80 overflow-y-auto">
          {activityLogs.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#A1A1AA]">
              No audit log entries recorded yet.
            </div>
          ) : (
            activityLogs.map((log) => (
              <div key={log.id} className="px-4 py-3 flex flex-wrap items-start justify-between gap-2 text-xs">
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-white">{log.action}</span>
                    {log.result && (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                          log.result === 'success'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : log.result === 'blocked'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-red-500/20 text-red-300'
                        }`}
                      >
                        {log.result}
                      </span>
                    )}
                    {log.target && (
                      <span className="text-[10px] font-mono text-[#A1A1AA] bg-[#212121] px-2 py-0.5 rounded">
                        {log.target}
                      </span>
                    )}
                  </div>
                  {log.detail && <p className="text-[#D4D4D8] break-words">{log.detail}</p>}
                  <div className="text-[10px] font-mono text-[#A1A1AA]">
                    Actor: {log.actorEmail}
                    {log.actorUid ? ` · UID: ${log.actorUid}` : ''}
                  </div>
                </div>
                <span className="text-[10px] font-mono-tabular text-[#A1A1AA] shrink-0">
                  {formatAuditTime(log.createdAt)}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
